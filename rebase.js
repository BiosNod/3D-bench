/*
Пакетный ребейз всех локальных веток на целевую ветку с авторезолвом типовых конфликтов.
Ветки решений со временем уходят далеко от ветки задач, а пересаживать два десятка
веток руками долго. Скрипт для каждой ветки делает чекаут, чистит остатки прошлых
оборванных ребейзов, выкидывает коммиты-дубликаты, бинарные конфликты забирает
из целевой ветки, пустые коммиты скипает, а на текстовых конфликтах сдаётся
и откатывает ветку. Каждый автошаг виден в логе, молчаливых правок нет.
Флаги: --push (форс-пуш успеха), --dry-run (только план), --backup (backup-ветки),
--no-drop (не выкидывать дубликаты, перекатывать историю как есть),
--yes (не спрашивать подтверждения, сразу работать).
*/
const {execSync, execFileSync} = require("node:child_process");
const fileSystem = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");

// ─── Конфигурация ────────────────────────────────────────────
// Ветка, на которую пересаживаем все остальные
const TARGET_BRANCH = "tasks";
/*
При ребейзе ours — это целевая ветка (та, на которую садимся),
а theirs — накатываемый коммит. Поэтому -X ours означает,
что в спорных местах побеждает целевая ветка.
*/
const STRATEGY = "ours";
// Форс-пуш каждой успешно пересаженной ветки
const PUSH_AFTER = process.argv.includes("--push");
// Только показать план, ничего не менять
const DRY_RUN = process.argv.includes("--dry-run");
// Не спрашивать подтверждения, сразу работать (для неинтерактивных запусков)
const AUTO_YES = process.argv.includes("--yes") || process.argv.includes("-y");
// Перед ребейзом сохранять backup-ветку с исходным состоянием
const CREATE_BACKUPS = process.argv.includes("--backup");
// Не выкидывать дубликаты, перекатывать историю как есть
const NO_DROP = process.argv.includes("--no-drop");
// Предел итераций авторезолва на ветку, защита от бесконечного цикла
const MAX_AUTO_RESOLVE_ATTEMPTS = 200;

/*
Быстрая проверка бинарности по расширению. Такие файлы git смержить
не может в принципе, поэтому при конфликте их всегда забираем
из целевой ветки без раздумий. Неизвестные расширения проверяются
дальше по содержимому (NUL-байт в стадиях конфликта).
*/
const KNOWN_BINARY_EXTENSIONS = new Set([
	// Модели и анимации
	".vrm", ".vrma", ".glb",
	// Картинки и окружения
	".png", ".jpg", ".jpeg", ".ico", ".hdr",
	// Шрифты
	".woff", ".woff2", ".ttf", ".otf",
	// Бинарные модули и данные
	".wasm", ".bin", ".dat",
	// Медиа
	".mp3", ".ogg", ".wav", ".mp4",
	// Архивы, документы, исполняемые файлы
	".zip", ".gz", ".pdf",
	".exe", ".dll"
]);

// ─── Хелперы ─────────────────────────────────────────────────
/**
 * Выполняет git-команду и возвращает вывод без концевых пробелов.
 * При ненулевом коде возврата бросает исключение, поэтому подходит
 * только для команд, которые обязаны succeed. Для терпимых к ошибкам
 * случаев есть gitSafe.
 * @param {string} cmd - Команда без префикса git, например "status --short".
 * @param {object} env - Переменные окружения дочернего процесса.
 * @returns {string} Обрезанный stdout команды.
 */
function git(cmd, env = process.env) {
	return execSync(`git ${cmd}`, {encoding: "utf-8", env}).trim();
}

/**
 * Тот же git, но без исключений: результат всегда объект со статусом.
 * Нужен везде, где неуспех штатный: конфликт ребейза, отсутствие ветки.
 * @param {string} cmd - Команда без префикса git.
 * @param {object} env - Переменные окружения дочернего процесса.
 * @returns {{ok: boolean, out: string}} Признак успеха и вывод либо текст ошибки.
 */
function gitSafe(cmd, env = process.env) {
	try { return {ok: true, out: git(cmd, env)}; } catch (e) {
		return {
			ok: false,
			out: (e.stderr || e.message || "").trim()
		};
	}
}

/**
 * Печатает строку в stdout с переводом строки.
 * @param {string} msg - Сообщение для пользователя.
 */
function log(msg) { process.stdout.write(msg + "\n"); }

/**
 * Задаёт вопрос в консоли и ждёт ответа пользователя.
 * @param {string} question - Текст приглашения.
 * @returns {Promise<string>} То, что ввёл пользователь.
 */
function ask(question) {
	const rl = readline.createInterface({input: process.stdin, output: process.stdout});
	return new Promise((resolve) => rl.question(question, (a) => {
		rl.close();
		resolve(a);
	}));
}

/**
 * Строит карту несмерженных путей вида «файл → номера стадий конфликта».
 * Источник — git ls-files -u: каждая строка описывает одну стадию одного файла
 * в формате "<права> <sha> <стадия>\t<путь>". Пустая карта означает, что
 * несмерженных файлов нет: ребейз либо чист, либо встал не на конфликте слияния.
 * @returns {Map<string, number[]>} Карта путей к спискам стадий.
 */
function listUnmergedFiles() {
	// Флаг -u показывает только записи индекса со стадиями выше нуля, то есть конфликтные
	const output = git("ls-files -u");
	const stagesByFile = new Map();
	if (!output)
		return stagesByFile;
	for (const line of output.split("\n")) {
		// Путь отделён от метаданных табом, сам путь таб содержать не может
		const tabIndex = line.indexOf("\t");
		if (tabIndex < 0)
			continue;
		// Метаданные идут через пробел, номер стадии — третий элемент
		const meta = line.slice(0, tabIndex).split(" ");
		const filePath = line.slice(tabIndex + 1);
		const stage = Number(meta[2]);
		if (!filePath || !Number.isInteger(stage))
			continue;
		if (!stagesByFile.has(filePath))
			stagesByFile.set(filePath, []);
		stagesByFile.get(filePath).push(stage);
	}
	return stagesByFile;
}

/**
 * Читает вывод git-команды сырыми байтами без декодирования в текст.
 * Нужно для проверки стадий конфликта на бинарность: текстовый вывод
 * повредил бы NUL-байты, по которым бинарники и опознаются.
 * @param {string[]} args - Аргументы git уже разбитые по словам, без шелла и кавычек.
 * @returns {Buffer|null} Сырой вывод или null, если команда не удалась.
 */
function gitBufferSafe(args) {
	try {
		return execFileSync("git", args, {stdio: ["ignore", "pipe", "pipe"]});
	} catch (error) {
		console.warn(`Не смог прочитать стадию файла: ${args.join(" ")} — ${error.message}`);
		return null;
	}
}

/**
 * Проверяет, бинарный ли конфликтный файл.
 * Сначала дешёвый путь по расширению, потом точный: читает содержимое
 * стадий конфликта и ищет NUL-байт. Текстовые файлы NUL-байтов не содержат,
 * поэтому проверка надёжна для любых расширений.
 * @param {string} filePath - Путь из корня репозитория.
 * @param {number[]} stages - Номера стадий конфликта из listUnmergedFiles.
 * @returns {boolean} True, если файл бинарный и его можно брать из целевой ветки.
 */
function isBinaryConflicted(filePath, stages) {
	// Большинство игровых ассетов опознаётся по имени без чтения содержимого
	const extension = path.extname(filePath).toLowerCase();
	if (KNOWN_BINARY_EXTENSIONS.has(extension))
		return true;
	/*
	Запись :<стадия>:<путь> — доступ к стадии конфликта. Стадия 2 — версия
	целевой ветки (ours при ребейзе), стадия 3 — накатываемого коммита (theirs).
	*/
	for (const stage of stages ?? [])
		if (gitBufferSafe(["show", `:${stage}:${filePath}`])?.includes(0))
			return true;
	return false;
}

/**
 * Проверяет, идёт ли прямо сейчас какой-то ребейз.
 * Git во время ребейза держит служебный каталог rebase-merge (merge-бэкенд)
 * или rebase-apply (apply-бэкенд). Используется и как стартовый гард,
 * и как условие выхода из цикла авторезолва.
 * @returns {boolean} True, пока ребейз не закончен и не оборван.
 */
function rebaseInProgress() {
	const gitDir = git("rev-parse --git-dir");
	return fileSystem.existsSync(path.join(gitDir, "rebase-merge"))
		|| fileSystem.existsSync(path.join(gitDir, "rebase-apply"));
}

/**
 * Возвращает список неотслеживаемых файлов.
 * Формат porcelain v1 стабилен для парсинга: неотслеживаемое начинается
 * с "?? ". Флаг --untracked-files=all нужен, чтобы видеть файлы внутри
 * неотслеживаемых каталогов, а не только сами каталоги.
 * @returns {string[]} Пути из корня репозитория.
 */
function listUntrackedFiles() {
	return git("status --porcelain=v1 --untracked-files=all")
		.split("\n")
		.filter((line) => line.startsWith("?? "))
		.map((line) => line.slice(3).trim().replace(/^"|"$/g, ""))
		.filter(Boolean);
}

/**
 * Убирает остатки прошлых оборванных ребейзов.
 * Проблема: после abort в дереве остаётся untracked-файл, который трекается
 * в целевой ветке или в накатываемой. Следующий ребейз падает ещё на старте
 * с "untracked working tree files would be overwritten by merge". Удаляются
 * только файлы, трекаемые хотя бы в одной из указанных веток, чужой мусор цел.
 * @param {string[]} references - Ветки, чей состав считается своим (цель и текущая).
 * @returns {string[]} Пути удалённых файлов.
 */
function removeUntrackedShadowedBy(references) {
	const untracked = listUntrackedFiles();
	if (!untracked.length)
		return [];
	// Собираем множество трекаемых путей указанных веток без чекаута
	const tracked = new Set();
	for (const reference of references)
		for (const entry of git(`ls-tree -r --name-only ${reference}`).split("\n")) {
			const name = entry.trim();
			if (name)
				tracked.add(name);
		}
	const removed = [];
	for (const file of untracked) {
		// Нет в трекаемых — не наше, оставляем как было
		if (!tracked.has(file))
			continue;
		try {
			fileSystem.rmSync(path.join(process.cwd(), file), {force: true});
			removed.push(file);
		} catch (error) {
			log(`   ⚠️ не смог убрать ${file}: ${error.message}`);
		}
	}
	return removed;
}

/**
 * Забирает конфликтный файл из целевой ветки и сразу stages результат.
 * Аргументы идут массивом, а не шелл-строкой, поэтому пробелы в именах
 * безопасны. Запасной вариант — git rm: если файла нет на стороне цели
 * (цель его удалила), то «взять версию цели» означает удалить.
 * @param {string} filePath - Путь из корня репозитория.
 */
function takeOursAndStage(filePath) {
	try {
		execFileSync("git", ["checkout", "--ours", "--", filePath], {stdio: "pipe"});
		execFileSync("git", ["add", "--", filePath], {stdio: "pipe"});
	} catch {
		execFileSync("git", ["rm", "-q", "--", filePath], {stdio: "pipe"});
	}
}

/**
 * Создаёт во временном каталоге node-скрипт — редактор очереди ребейза.
 * Зачем: коммиты-дубликаты (тот же subject уже есть в целевой ветке) нельзя
 * перекатывать — они воскрешают давно удалённые файлы. Редактор выкидывает
 * такие pick-и из todo ещё до старта, а выкинутое пишет в лог дропа для отчёта.
 * Git вызывает редактор как `node <файл> <subjects> <todo>`: путь к списку subject
 * идёт вторым аргументом, а todo git всегда дописывает последним. Поэтому в коде
 * todo берётся из последнего argv, а не из фиксированной позиции — перепутать
 * порядок значит молча ничего не дропать, редактор тогда читает не те файлы.
 * Ловушка формата: строки todo выглядят как `pick <sha> # <subject>` — решётку
 * с пробелом после sha нужно срезать до сравнения, иначе точное совпадение
 * с subjects из `git log` никогда не сработает и дроп снова будет нулевым.
 * Путь к логу дропа передаётся переменной окружения REBASE_DROP_LOG.
 * Ловушка экранирования: тело собирается template-литералами, поэтому обратные
 * слеши в нём дублируются, иначе \r и \n превратятся в настоящие переводы строк
 * прямо в генерируемом файле и сломают его синтаксис.
 * @returns {string} Путь к созданному файлу редактора.
 */
function writeDropEditor() {
	// Имя с pid исключает столкновения при параллельных запусках
	const editorPath = path.join(os.tmpdir(), `rebase-drop-editor-${process.pid}.js`);
	/*
	Каждая строка массива — одна строка будущего файла. Совпадение subject
	идёт точным сравнением через Set, без регулярок по subject, чтобы скобки
	и плюсы в сообщениях коммитов не мешали.
	*/
	const editorLines = [
		`const fileSystem = require("node:fs");`,
		`const dropSubjectsPath = process.argv[2];`,
		`const todoPath = process.argv[process.argv.length - 1];`,
		`const dropLogPath = process.env.REBASE_DROP_LOG;`,
		`const dropSubjects = new Set(`,
		`	String(fileSystem.readFileSync(dropSubjectsPath, "utf8")).split(/\\r?\\n/).map((l) => l.trim()).filter(Boolean)`,
		`);`,
		`const keptLines = [];`,
		`const droppedLines = [];`,
		`for (const line of String(fileSystem.readFileSync(todoPath, "utf8")).split(/\\r?\\n/)) {`,
		`	const match = line.trim().match(/^(pick|p)\\s+[0-9a-f]+\\s+(.+)$/);`,
		`	if (!match) {`,
		`		keptLines.push(line);`,
		`		continue;`,
		`	}`,
		`	const subject = match[2].trim().replace(/^#\\s*/, "");`,
		`	if (dropSubjects.has(subject))`,
		`		droppedLines.push(line);`,
		`	else`,
		`		keptLines.push(line);`,
		`}`,
		`fileSystem.writeFileSync(todoPath, keptLines.join("\\n"));`,
		`if (droppedLines.length > 0 && dropLogPath)`,
		`	fileSystem.writeFileSync(dropLogPath, droppedLines.join("\\n") + "\\n");`
	];
	fileSystem.writeFileSync(editorPath, editorLines.join("\n"));
	return editorPath;
}

/**
 * Читает лог дропа, оставленный редактором очереди для одной ветки.
 * Отсутствующий файл штатный (дропать было нечего), остальные ошибки чтения
 * показываются предупреждением. Чтение никогда не бросает исключений.
 * @param {string} dropLogPath - Путь к файлу лога дропа ветки.
 * @returns {string[]} Строки todo, выкинутые редактором.
 */
function readDropLog(dropLogPath) {
	try {
		return String(fileSystem.readFileSync(dropLogPath, "utf8"))
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
	} catch (error) {
		if (error?.code !== "ENOENT")
			console.warn(`Не смог прочитать лог дропа: ${dropLogPath} — ${error.message}`);
		return [];
	}
}

/**
 * Считает, сколько pick-ов осталось в очереди текущего ребейза.
 * Читает служебный файл git-rebase-todo: комментарии и пустые строки не в счёт.
 * Нужно как контроль срабатывания редактора дропа: если дубликаты не выкинулись,
 * очередь окажется заметно длиннее ожидаемой. Отсутствие файла — не ошибка.
 * @returns {number|null} Число оставшихся pick-ов или null, если узнать нельзя.
 */
function countRemainingTodoPicks() {
	try {
		const gitDir = git("rev-parse --absolute-git-dir");
		const todoPath = path.join(gitDir, "rebase-merge", "git-rebase-todo");
		if (!fileSystem.existsSync(todoPath))
			return null;
		return String(fileSystem.readFileSync(todoPath, "utf8"))
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("#"))
			.length;
	} catch {
		return null;
	}
}

/**
 * Возвращает subject коммита, на котором ребейз сейчас стоит.
 * Git кладёт сообщение накатываемого коммита в rebase-merge/message.
 * Нужно только для понятных логов скипа пустых коммитов; если прочитать
 * не вышло — тихо null, вызывающий всё равно напечатает строку скипа без subject.
 * @returns {string|null} Первая строка сообщения или null.
 */
function currentRebaseSubject() {
	try {
		const gitDir = git("rev-parse --absolute-git-dir");
		const messagePath = path.join(gitDir, "rebase-merge", "message");
		if (!fileSystem.existsSync(messagePath))
			return null;
		return String(fileSystem.readFileSync(messagePath, "utf8")).split(/\r?\n/)[0].trim() || null;
	} catch {
		return null;
	}
}

/**
 * Пост-проверка: ветка после успеха должна отличаться от цели только файлами решений.
 * Сигналы утечки: правки rebase.js (скрипт общий, решения его не трогают) и файлы
 * в ragdoll-vrm/libs (каталог удалён из цели, его появление означает воскрешение
 * дубликата). Только предупреждает в лог, исход не меняет: лучше шум, чем тихая гниль.
 * @param {string} branch - Проверяемая ветка.
 */
function warnIfBranchLeaked(branch) {
	let changedNames = [];
	try {
		changedNames = git(`diff --name-only ${TARGET_BRANCH}...${branch}`)
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
	} catch (error) {
		log(`   ⚠️ не смог сверить ${branch} с ${TARGET_BRANCH}: ${error.message}`);
		return;
	}
	// Трёхточечный diff сравнивает базу слияния с tip ветки: при чистом ребейзе
	// база равна tip цели, и в списке только файлы решений
	if (changedNames.includes("rebase.js"))
		log("   ⚠️ утечка: ветка меняет rebase.js — похоже, затесался чужой коммит");
	const leakedLibs = changedNames.filter((name) => name === "ragdoll-vrm/libs" || name.startsWith("ragdoll-vrm/libs/"));
	if (leakedLibs.length > 0)
		log(`   ⚠️ утечка: в ветке ${leakedLibs.length} файлов из удалённого ragdoll-vrm/libs`);
}

// ─── 1. Проверки ────────────────────────────────────────────
(async () => {

	if (!gitSafe(`rev-parse --verify ${TARGET_BRANCH}`).ok) {
		log(`❌ Ветка "${TARGET_BRANCH}" не найдена.`);
		process.exit(1);
	}

	// Стартовый гард: поверх чужого недозавершённого ребейза стартовать нельзя,
	// иначе две очереди смешаются в одну кашу
	if (rebaseInProgress()) {
		log("❌ В репозитории уже идёт незавершённый ребейз.");
		log("   Разберись руками (rebase --continue/--skip/--abort), потом запускай снова.");
		process.exit(1);
	}

	// Грязное дерево tracked-файлов: ребейз смешал бы чужие правки с накатываемыми
	const dirty = git("diff --name-only HEAD").length > 0
		|| git("diff --cached --name-only").length > 0;

	if (dirty) {
		log("❌ Есть незакоммиченные изменения в tracked-файлах.");
		log("   Закоммить или застешь сам, потом запусти снова.");
		process.exit(1);
	}

	// ─── 2. Собираем ветки ─────────────────────────────────────
	// Все локальные ветки, кроме целевой и технических бэкапов прошлых прогонов
	const branches = git("for-each-ref --format=%(refname:short) refs/heads/")
		.split("\n")
		.map((b) => b.trim().replace(/^['"]|['"]$/g, ""))
		.filter((b) => b && b !== TARGET_BRANCH && !b.startsWith("backup/"));

	if (branches.length === 0) {
		log("Нет веток для ребейза.");
		process.exit(0);
	}

	log(`Целевая   : ${TARGET_BRANCH}`);
	log(`Стратегия : -X ${STRATEGY}`);
	log(`Бинарники : беру из ${TARGET_BRANCH} (--ours) автоматически`);
	log(`Дубликаты : ${NO_DROP ? "перекатываю как есть (--no-drop)" : "дропаю по subject из " + TARGET_BRANCH}`);
	log(`Бэкапы    : ${CREATE_BACKUPS ? "да" : "нет (--no-backup)"}`);
	log(`Push      : ${PUSH_AFTER ? "да" : "нет"}`);
	log(`Веток     : ${branches.length}`);
	log(`Список    : ${branches.join(", ")}`);
	log("");

	if (DRY_RUN) {
		log("🔍 DRY RUN — ничего не делаю.");
		process.exit(0);
	}

	const answer = AUTO_YES ? "y" : await ask("Продолжить? (y/N): ");
	if (answer.toLowerCase() !== "y") {
		log("Отмена.");
		process.exit(0);
	}

	// ─── 3. Ребазим ────────────────────────────────────────────
	const failed = [];
	const done = [];
	const backups = [];
	const tempFilesToCleanup = [];

	let dropSubjectsPath = null;
	let dropEditorPath = null;
	if (!NO_DROP) {
		// Subjects цели одни на весь прогон, поэтому готовим дроп один раз до цикла
		const targetSubjects = git(`log --format=%s ${TARGET_BRANCH}`)
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
		dropSubjectsPath = path.join(os.tmpdir(), `rebase-drop-subjects-${process.pid}.txt`);
		fileSystem.writeFileSync(dropSubjectsPath, targetSubjects.join("\n") + "\n");
		tempFilesToCleanup.push(dropSubjectsPath);
		dropEditorPath = writeDropEditor();
		tempFilesToCleanup.push(dropEditorPath);
		log(`   🗑 subjects в ${TARGET_BRANCH}: ${targetSubjects.length}, дубликаты будут дропаться`);
	}

	for (const branch of branches) {
		const backup = `backup/${branch}`;
		log(`\n🔀 ${branch}`);

		// 3a. Бэкап-ветка (если не отключено)
		if (CREATE_BACKUPS) {
			gitSafe(`branch -D ${backup}`);
			git(`branch ${backup} ${branch}`);
			backups.push({branch, backup});
			log(`   📦 backup → ${backup}`);
		}

		// 3b. Чекаут + ребейз с авторезолвом бинарников
		// Чистим untracked-тени заранее: иначе ребейз не стартует с "would be overwritten"
		removeUntrackedShadowedBy([TARGET_BRANCH, branch]);
		// Форс-чекаут сбрасывает следы прошлого падения на этой же ветке
		if (!gitSafe(`checkout --quiet --force ${branch}`).ok) {
			log(`   ❌ не смог переключиться на ${branch} — пропускаю`);
			failed.push(branch);
			continue;
		}
		// Жёсткий сброс tracked-дерева к tip ветки, untracked при этом не трогаем
		git(`reset --quiet --hard HEAD`);
		removeUntrackedShadowedBy([TARGET_BRANCH, branch]);

		// Лог дропа свой на каждую ветку: редактор пишет туда выкинутые pick-и
		const dropLogPath = path.join(os.tmpdir(), `rebase-drop-${process.pid}-${branch}.txt`);
		try {
			fileSystem.rmSync(dropLogPath, {force: true});
		} catch (error) {
			log(`   ⚠️ не смог почистить ${dropLogPath}: ${error.message}`);
		}
		tempFilesToCleanup.push(dropLogPath);
		/*
		Окружение старта: редактор очереди плюс куда ему писать лог дропа.
		Без редактора (--no-drop) — обычный неинтерактивный ребейз в штатном окружении.
		Интерактивный режим нужен только ради редактора очереди, руками ничего не правим.
		*/
		const rebaseEnv = dropEditorPath ? {
			...process.env,
			GIT_SEQUENCE_EDITOR: `node "${dropEditorPath}" "${dropSubjectsPath}"`,
			REBASE_DROP_LOG: dropLogPath
		} : process.env;
		const rebaseCommand = dropEditorPath ? `rebase -i -X ${STRATEGY} ${TARGET_BRANCH}` : `rebase -X ${STRATEGY} ${TARGET_BRANCH}`;
		// Старт мог не состояться вовсе (сломанный редактор, битый todo): это не конфликт,
		// цикла авторезолва тут не будет, ветка сразу уходит в неуспешные
		const startResult = gitSafe(rebaseCommand, rebaseEnv);
		if (!startResult.ok && !rebaseInProgress()) {
			log(`   ❌ ребейз не стартовал: ${startResult.out.split("\n")[0]}`);
			failed.push(branch);
			continue;
		}
		if (rebaseInProgress()) {
			const remainingPicks = countRemainingTodoPicks();
			if (remainingPicks !== null)
				log(`   📋 picks в очереди: ${remainingPicks}`);
		}

		const autoResolvedFiles = [];
		let attempts = 0;
		let idleAttempts = 0;
		let previousUnmergedKey = null;
		/*
		Цикл авторезолва: крутится, пока ребейз висит. Каждая итерация либо двигает
		очередь (резолв, чистка, continue, skip), либо приближает сдачу через счётчик
		простоя. Счётчик обнуляется любым прогрессом, поэтому подряд скипается любое
		число пустых коммитов, а стоим на месте дважды — сдаёмся и откатываем ветку.
		*/
		while (rebaseInProgress() && attempts < MAX_AUTO_RESOLVE_ATTEMPTS) {
			attempts += 1;
			const stagesByFile = listUnmergedFiles();
			// Ключ текущего состояния: набор несмерженных путей. Смена ключа сама
			// по себе прогресс — значит, очередь двинулась на следующий коммит
			const unmergedKey = [...stagesByFile.keys()].sort().join("\n");
			const binaryConflicts = [];
			const textConflicts = [];
			for (const [filePath, stages] of stagesByFile)
				if (isBinaryConflicted(filePath, stages))
					binaryConflicts.push(filePath);
				else
					textConflicts.push(filePath);

			if (textConflicts.length > 0) {
				log("   ⚠️ текстовые конфликты — нужно руками:");
				textConflicts.slice(0, 10).forEach((filePath) => log(`      • ${filePath}`));
				if (textConflicts.length > 10)
					log(`      … и ещё ${textConflicts.length - 10}`);
				break;
			}

			// Тексты разруливать не умеем, поэтому любой текст — сразу сдача выше.
			// Ниже остаются только бинарники (резолвим сами) или пустая очередь
			// (чистим тени untracked и двигаем ребейз дальше).
			let progressed = unmergedKey !== previousUnmergedKey;
			previousUnmergedKey = unmergedKey;

			if (binaryConflicts.length > 0) {
				let resolveFailed = false;
				for (const filePath of binaryConflicts) {
					try {
						takeOursAndStage(filePath);
						autoResolvedFiles.push(filePath);
					} catch (error) {
						log(`   ⚠️ не смог взять из ${TARGET_BRANCH}: ${filePath}`);
						resolveFailed = true;
						break;
					}
				}
				if (resolveFailed)
					break;
				progressed = true;
				for (const filePath of binaryConflicts.slice(0, 20))
					log(`   🧷 взят из ${TARGET_BRANCH}: ${filePath}`);
				if (binaryConflicts.length > 20)
					log(`   🧷 … и ещё ${binaryConflicts.length - 20}`);
			} else {
				const cleaned = removeUntrackedShadowedBy([TARGET_BRANCH, branch]);
				if (cleaned.length > 0) {
					progressed = true;
					log(`   🧹 убраны мешающие untracked: ${cleaned.length}`);
				}
			}

			const stoppedSubject = currentRebaseSubject();
			// Continue может открыть редактор сообщения коммита — глушим его в no-op,
			// очередь при этом уже почищена редактором на старте и руками не правится
			const continued = gitSafe("-c core.editor=true rebase --continue");
			if (!rebaseInProgress())
				break;
			if (continued.ok) {
				progressed = true;
			} else if (/no changes|empty|nothing to commit/i.test(continued.out)) {
				/*
				Второй вид пустой остановки: pick стал пустым (содержимое уже есть
				в цели), continue падает с "now empty" — тогда нужен skip. Скип
				пустого коммита потерь не несёт: изменений в нём нет по определению.
				*/
				const skipped = gitSafe("-c core.editor=true rebase --skip");
				progressed = skipped.ok;
				log(`   ⏭ скипнут пустой коммит${stoppedSubject ? `: ${stoppedSubject}` : ""}`);
				if (!rebaseInProgress())
					break;
			}

			if (progressed)
				idleAttempts = 0;
			else {
				idleAttempts += 1;
				if (idleAttempts >= 2)
					break;
			}
		}

		const droppedDuplicates = dropEditorPath ? readDropLog(dropLogPath) : [];
		// Отчёт редактора очереди: что именно выкинули как дубликаты, поимённо
		if (droppedDuplicates.length > 0) {
			log(`   🗑 дропнуты дубликаты (уже есть в ${TARGET_BRANCH}): ${droppedDuplicates.length}`);
			droppedDuplicates
				.slice(0, 10)
				.map((line) => line.replace(/^(pick|p)\s+[0-9a-f]+\s+#?\s*/, ""))
				.forEach((subject) => log(`      • ${subject}`));
			if (droppedDuplicates.length > 10)
				log(`      … и ещё ${droppedDuplicates.length - 10}`);
		}

		if (!rebaseInProgress() && listUnmergedFiles().size === 0) {
			// Успех: очередь пуста и несмерженных не осталось — ветка пересажена
			if (autoResolvedFiles.length > 0)
				log(`   ✅ OK (бинарников взято из ${TARGET_BRANCH}: ${autoResolvedFiles.length})`);
			else
				log("   ✅ OK");
			done.push(branch);
			// Сразу сверяем итог с целью: тихий реплей чужого коммита должен орать в лог
			warnIfBranchLeaked(branch);

			if (PUSH_AFTER) {
				git(`push --force-with-lease origin ${branch}`);
				log("   📤 pushed");
			}
		} else {
			// Неуспех: текстовый конфликт, неудачный резолв или простой.
			// Откатываем ребейз, чистим тени untracked за собой и кладём ветку
			// в неуспешные. С бэкапом дополнительно откатываем ветку на исходник.
			log("   ❌ Конфликт — откатываю");
			gitSafe("rebase --abort");
			removeUntrackedShadowedBy([TARGET_BRANCH, branch]);

			if (CREATE_BACKUPS) {
				gitSafe(`reset --hard ${backup}`);
				log(`   ↩️  восстановлено из ${backup}`);
			}

			failed.push(branch);
		}
	}

	// ─── 4. Возврат на целевую ─────────────────────────────────
	// Какой бы ни была последняя обработанная ветка, заканчиваем на целевой,
	// чтобы следующий запуск и ручная работа начинались из понятного места
	git(`checkout --quiet ${TARGET_BRANCH}`);

	// ─── 5. Итог ───────────────────────────────────────────────
	log("\n" + "═".repeat(50));

	if (failed.length === 0) {
		log(`✅ Готово. ${done.length} веток ребазированы.`);
	} else {
		log("⚠️  Не вышло (откачены на бэкап):");
		failed.forEach((b) => log(`   • ${b}`));
	}

	log("");

	if (CREATE_BACKUPS && backups.length) {
		log("Бэкап-ветки сохранены как backup/<имя>.");
		log("Удалить когда убедишься что всё ок:");
		log(`   git branch -D ${backups.map((b) => b.backup).join(" ")}`);
	} else if (!CREATE_BACKUPS) {
		log("Бэкапы не создавались (--no-backup).");
	}

	// Временные файлы редактора, subjects и логов дропа за собой не оставляем
	for (const tempFile of tempFilesToCleanup)
		try {
			fileSystem.rmSync(tempFile, {force: true});
		} catch (error) {
			log(`Не смог убрать временный файл ${tempFile}: ${error.message}`);
		}

})();

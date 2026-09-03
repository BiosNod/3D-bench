// rebase.js
const {execSync} = require("node:child_process");
const readline = require("node:readline");

// ─── Конфигурация ────────────────────────────────────────────
const TARGET_BRANCH = "tasks";
const STRATEGY = "ours";    // tasks побеждает
const PUSH_AFTER = process.argv.includes("--push");
const DRY_RUN = process.argv.includes("--dry-run");
const CREATE_BACKUPS = process.argv.includes("--backup");

// ─── Хелперы ─────────────────────────────────────────────────
function git(cmd) {
	return execSync(`git ${cmd}`, {encoding: "utf-8"}).trim();
}

function gitSafe(cmd) {
	try { return {ok: true, out: git(cmd)}; } catch (e) {
		return {
			ok: false,
			out: (e.stderr || e.message || "").trim()
		};
	}
}

function log(msg) { process.stdout.write(msg + "\n"); }

function ask(question) {
	const rl = readline.createInterface({input: process.stdin, output: process.stdout});
	return new Promise((resolve) => rl.question(question, (a) => {
		rl.close();
		resolve(a);
	}));
}

// ─── 1. Проверки ────────────────────────────────────────────
(async () => {

	if (!gitSafe(`rev-parse --verify ${TARGET_BRANCH}`).ok) {
		log(`❌ Ветка "${TARGET_BRANCH}" не найдена.`);
		process.exit(1);
	}

	const dirty = git("diff --name-only HEAD").length > 0
		|| git("diff --cached --name-only").length > 0;

	if (dirty) {
		log("❌ Есть незакоммиченные изменения в tracked-файлах.");
		log("   Закоммить или застешь сам, потом запусти снова.");
		process.exit(1);
	}

	// ─── 2. Собираем ветки ─────────────────────────────────────
	const branches = git("for-each-ref --format=%(refname:short) refs/heads/")
		.split("\n")
		.map((b) => b.trim().replace(/^['"]|['"]$/g, ""))
		.filter((b) => b && b !== TARGET_BRANCH);

	if (branches.length === 0) {
		log("Нет веток для ребейза.");
		process.exit(0);
	}

	log(`Целевая   : ${TARGET_BRANCH}`);
	log(`Стратегия : -X ${STRATEGY}`);
	log(`Бэкапы    : ${CREATE_BACKUPS ? "да" : "нет (--no-backup)"}`);
	log(`Push      : ${PUSH_AFTER ? "да" : "нет"}`);
	log(`Веток     : ${branches.length}`);
	log(`Список    : ${branches.join(", ")}`);
	log("");

	if (DRY_RUN) {
		log("🔍 DRY RUN — ничего не делаю.");
		process.exit(0);
	}

	const answer = await ask("Продолжить? (y/N): ");
	if (answer.toLowerCase() !== "y") {
		log("Отмена.");
		process.exit(0);
	}

	// ─── 3. Ребазим ────────────────────────────────────────────
	const failed = [];
	const done = [];
	const backups = [];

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

		// 3b. Чекаут + ребейз
		git(`checkout --quiet ${branch}`);
		const res = gitSafe(`rebase -X ${STRATEGY} ${TARGET_BRANCH}`);

		if (res.ok) {
			log("   ✅ OK");
			done.push(branch);

			if (PUSH_AFTER) {
				git(`push --force-with-lease origin ${branch}`);
				log("   📤 pushed");
			}
		} else {
			log("   ❌ Конфликт — откатываю");
			gitSafe("rebase --abort");

			if (CREATE_BACKUPS) {
				gitSafe(`reset --hard ${backup}`);
				log(`   ↩️  восстановлено из ${backup}`);
			}

			failed.push(branch);
		}
	}

	// ─── 4. Возврат на целевую ─────────────────────────────────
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

})();

/**
 * Единый механизм опций прогона дифференциальных тестов lookAt.
 *
 * Опции могут приходить из двух источников, поддерживаемых и CLI-раннером
 * (lookAt.cli.js), и обёрткой node:test (lookAt.test.js, где CLI-флаги
 * невозможны — их разбирает сам node --test, поэтому там используются
 * переменные окружения, которые легко задать в конфигурации запуска IDE):
 *
 *     LOOKAT_CATEGORIES=fixed,gridSweep   прогон только указанных категорий
 *     LOOKAT_LIMIT=100                    обрезать категории до N сценариев
 *     LOOKAT_REPORT_DIR=путь              папка JSON-отчётов
 *
 * В CLI приоритет у аргументов --categories/--limit/--reportDir:
 * они перекрывают одноимённые переменные окружения.
 */

/**
 * Разбирает опции прогона из переменных окружения и аргументов CLI.
 * @param {object} parameters - источники опций
 * @param {string[]} [parameters.argv] - аргументы командной строки вида --key=value
 * @param {object} [parameters.env] - переменные окружения процесса
 * @returns {{categories: string | null, limit: number | null, reportDir: string | null}}
 *     разобранные опции
 */
export function parseRunOptions({ argv = [], env = {} } = {}) {
    const options = {
        categories: env.LOOKAT_CATEGORIES ?? null,
        limit: env.LOOKAT_LIMIT ? Number(env.LOOKAT_LIMIT) : null,
        reportDir: env.LOOKAT_REPORT_DIR ?? null,
    };

    // Аргументы CLI перекрывают переменные окружения
    for (const argument of argv) {
        if (!argument.startsWith('--'))
            continue;

        const [key, value = ''] = argument.slice(2).split('=');

        if (key === 'categories')
            options.categories = value;
        else if (key === 'limit')
            options.limit = value ? Number(value) : null;
        else if (key === 'reportDir')
            options.reportDir = value;
    }

    return options;
}

/**
 * Применяет опции к списку категорий: фильтр по именам и лимит кейсов.
 * @param {object[]} categories - категории сценариев
 * @param {{categories: string | null, limit: number | null}} options - опции
 * @returns {object[]} отфильтрованные категории
 */
export function applyCategoryOptions(categories, options) {
    let filteredCategories = categories;

    if (options.categories)
        filteredCategories = filteredCategories.filter(
            (category) => options.categories.split(',').includes(category.name)
        );

    if (options.limit) {
        const limit = options.limit;

        filteredCategories = filteredCategories.map((category) => ({
            name: category.name,
            cases: category.cases.slice(0, limit),
        }));
    }

    return filteredCategories;
}
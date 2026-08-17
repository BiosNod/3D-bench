/**
 * Генерация отчётов дифференциального прогона lookAt.
 *
 * Единый источник правды для отчётности: сюда вынесены построение
 * сводной таблицы, топ-аномалий и JSON-файлов, чтобы и CLI-раннер
 * (lookAt.cli.js), и обёртка node:test (lookAt.test.js) формировали
 * отчёты одинаково. Прогон сценариев сюда не входит — он в testSuite.js.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Форматирует число в компактный вид для таблиц и топ-аномалий.
 * @param {number} value - число
 * @returns {string} строка
 */
export function formatMetric(value) {
    if (value === null || value === undefined)
        return '—';

    if (value === 0)
        return '0';

    return value.toExponential(2);
}

/**
 * Ключ сортировки результата по максимальной метрике.
 * @param {object} result - результат решения
 * @returns {number} ключ сортировки
 */
function resultSortKey(result) {
    return Math.max(
        result.rollError ?? 0,
        result.quaternionError ?? 0
    );
}

/**
 * Форматирует счётчики оценок категории.
 * @param {object} methodSummary - сводка метода
 * @returns {string} строка вида "28/0/0"
 */
function gradeCounts(methodSummary) {
    return `${methodSummary.PASS}/${methodSummary.WARN}/${methodSummary.FAIL}`;
}

/**
 * Возвращает худшую метрику результата или прочерк.
 * @param {object | undefined} worstResult - худший результат
 * @returns {string} строка
 */
function worstMetric(worstResult) {
    if (!worstResult)
        return '—';

    return formatMetric(resultSortKey(worstResult));
}

/**
 * Строит сводную таблицу по категориям.
 * Колонки оценок и максимальных ошибок формируются динамически под список решений.
 * @param {object[]} categories - результаты категорий (runCategory)
 * @param {{name: string}[]} solutions - список решений
 * @returns {string} текст таблицы
 */
export function buildSummaryTable(categories, solutions) {
    const gradeColumns = solutions.map((solution) => `${solution.name} P/W/F`.padStart(18));
    const errorColumns = solutions.map((solution) => `maxErr ${solution.name}`.padStart(20));
    const header = [
        'Категория'.padEnd(18),
        'Кейсы'.padStart(7),
        'builtIn P/W/F'.padStart(17),
        ...gradeColumns,
        ...errorColumns,
    ].join(' | ');

    const rows = [header, '-'.repeat(header.length)];

    for (const category of categories) {
        const gradeCells = solutions.map((solution) => gradeCounts(category[solution.name]).padStart(18));
        const errorCells = solutions.map((solution) => {
            const worstResult = category[solution.name].worstResult[0];
            return worstMetric(worstResult).padStart(20);
        });

        rows.push([
            category.categoryName.padEnd(18),
            String(category.total).padStart(7),
            gradeCounts(category.builtIn).padStart(17),
            ...gradeCells,
            ...errorCells,
        ].join(' | '));
    }

    return rows.join('\n');
}

/**
 * Собирает худшие результаты решения по всем сценариям, отсортированные
 * по убыванию максимальной метрики.
 * @param {object[]} allResults - результаты всех сценариев
 * @param {string} solutionName - имя решения
 * @returns {object[]} отсортированные худшие результаты
 */
export function collectWorstResults(allResults, solutionName) {
    return allResults
        .map((result) => ({ scenarioName: result.scenarioName, ...result[solutionName] }))
        .filter((result) => result.grade !== 'PASS')
        .sort((left, right) => resultSortKey(right) - resultSortKey(left));
}

/**
 * Строит текст топ-аномалий решения.
 * @param {string} solutionName - имя решения
 * @param {object[]} worstResults - отсортированные худшие результаты
 * @returns {string} текст топ-аномалий
 */
export function buildAnomalyTopText(solutionName, worstResults) {
    const topResults = worstResults.slice(0, 10);

    if (topResults.length === 0)
        return `  ${solutionName}: аномалий нет — полное совпадение с эталоном.`;

    const lines = [`  ${solutionName}: топ-${topResults.length} аномалий`];

    for (const result of topResults) {
        lines.push(
            `    [${result.grade}] ${result.scenarioName}`
            + `  quat=${formatMetric(result.quaternionError)}`
            + `  roll=${formatMetric(result.rollError)}`
            + `  aim=${formatMetric(result.aimDeviation)}`
            + `  max=${formatMetric(resultSortKey(result))}`
            + (result.status !== 'ok' ? `  status="${result.status}"` : '')
            + (result.reason ? `  причина: ${result.reason}` : '')
        );
    }

    return lines.join('\n');
}

/**
 * Режектор сериализации: убирает из JSON-отчёта дублирующиеся описания,
 * пустые флаги и null-поля, чтобы файл отчёта не раздувался.
 * @param {string} key - имя поля
 * @param {*} value - значение поля
 * @returns {*} значение или undefined (поле пропускается)
 */
function compactReportReplacer(key, value) {
    if (key === 'description')
        return undefined;

    if (key === 'flags' && value && Object.keys(value).length === 0)
        return undefined;

    if (value === null)
        return undefined;

    return value;
}

/**
 * Сохраняет JSON-отчёт в файл.
 * @param {string} reportDirectory - папка отчётов
 * @param {string} fileName - имя файла
 * @param {object} content - содержимое отчёта
 */
export function saveReport(reportDirectory, fileName, content) {
    mkdirSync(reportDirectory, { recursive: true });
    const reportPath = join(reportDirectory, fileName);

    writeFileSync(reportPath, JSON.stringify(content, compactReportReplacer, 2));
    console.log(`Отчёт сохранён: ${reportPath}`);
}

/**
 * Собирает полный отчёт: агрегаты по категориям и результаты всех сценариев.
 * @param {object} parameters - параметры отчёта
 * @param {object[]} parameters.categoryResults - результаты категорий (runCategory)
 * @param {object[]} parameters.allResults - результаты всех сценариев
 * @param {{name: string}[]} parameters.solutions - список решений
 * @param {number} parameters.totalCaseCount - общее число сценариев
 * @param {number} parameters.elapsedMilliseconds - время прогона
 * @param {string} parameters.threeRevision - ревизия Three.js
 * @returns {object} содержимое отчёта
 */
export function buildFullReport({
    categoryResults,
    allResults,
    solutions,
    totalCaseCount,
    elapsedMilliseconds,
    threeRevision,
}) {
    const executedAt = new Date().toISOString();
    const categorySummaries = categoryResults.map((category) => ({
        categoryName: category.categoryName,
        total: category.total,
        builtIn: {
            PASS: category.builtIn.PASS,
            WARN: category.builtIn.WARN,
            FAIL: category.builtIn.FAIL,
        },
        solutions: Object.fromEntries(solutions.map((solution) => [
            solution.name,
            {
                PASS: category[solution.name].PASS,
                WARN: category[solution.name].WARN,
                FAIL: category[solution.name].FAIL,
            },
        ])),
    }));

    return {
        threeRevision,
        executedAt,
        totalCases: totalCaseCount,
        elapsedSeconds: elapsedMilliseconds / 1000,
        solutions: solutions.map((solution) => solution.name),
        categories: categorySummaries,
        results: allResults,
    };
}

/**
 * Собирает отчёт по аномалиям: только сценарии с расхождениями.
 * @param {object} parameters - параметры отчёта
 * @param {object[]} parameters.allResults - результаты всех сценариев
 * @param {{name: string}[]} parameters.solutions - список решений
 * @param {string} parameters.executedAt - момент прогона
 * @param {string} parameters.threeRevision - ревизия Three.js
 * @returns {object} содержимое отчёта
 */
export function buildAnomaliesReport({ allResults, solutions, executedAt, threeRevision }) {
    const anomalyResults = allResults.filter(
        (result) => solutions.some((solution) => result[solution.name].grade !== 'PASS')
    );

    return {
        threeRevision,
        executedAt,
        anomalyCount: anomalyResults.length,
        results: anomalyResults,
    };
}
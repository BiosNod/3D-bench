/**
 * Точка входа дифференциального теста lookAt (CLI с отчётами).
 *
 * Запуск из папки проекта: npm test
 *
 * Опции (аргументы CLI или переменные окружения, см. options.js):
 *     --categories=fixed,gridSweep   прогон только указанных категорий
 *     --limit=100                    обрезать каждую категорию до N сценариев
 *     --reportDir=путь               папка для JSON-отчётов (по умолчанию tests/report)
 *
 * Результаты: сводная таблица и топ-аномалий в консоль, полный отчёт и
 * список аномалий в JSON. Формирование отчётов вынесено в reporting.js
 * (единый источник правды с обёрткой node:test lookAt.test.js), прогон —
 * в testSuite.js, список решений — в solutions.js, опции — в options.js.
 */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createAllScenarios } from './scenarioFactory.js';
import { runCategory } from './testSuite.js';
import { SOLUTIONS } from './solutions.js';
import { applyCategoryOptions, parseRunOptions } from './options.js';
import {
    buildAnomaliesReport,
    buildAnomalyTopText,
    buildFullReport,
    buildSummaryTable,
    collectWorstResults,
    saveReport,
} from './reporting.js';

const TEST_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPORT_DIRECTORY = join(TEST_DIRECTORY, 'report');

/**
 * Главная функция теста: прогон, таблица, топ-аномалий, JSON-отчёты.
 */
function main() {
    const options = parseRunOptions({ argv: process.argv.slice(2), env: process.env });
    const reportDirectory = options.reportDir ?? DEFAULT_REPORT_DIRECTORY;
    const categories = applyCategoryOptions(createAllScenarios(), options);
    const totalCaseCount = categories.reduce((sum, category) => sum + category.cases.length, 0);

    console.log(`Дифференциальный тест lookAt (Three.js r${THREE.REVISION})`);
    console.log(`Категорий: ${categories.length}, сценариев: ${totalCaseCount}`);
    console.log(`Решений: ${SOLUTIONS.map((solution) => solution.name).join(', ')}`);
    console.log('');

    const startedAt = Date.now();
    const categoryResults = categories.map((category) => runCategory(category, SOLUTIONS));
    const elapsedMilliseconds = Date.now() - startedAt;

    console.log(buildSummaryTable(categoryResults, SOLUTIONS));
    console.log(`Время выполнения: ${(elapsedMilliseconds / 1000).toFixed(1)} с`);
    console.log('');

    const allResults = categoryResults.flatMap((category) => category.results);

    console.log('Аномалии относительно встроенного lookAt:');

    for (const solution of SOLUTIONS) {
        const worstResults = collectWorstResults(allResults, solution.name);

        console.log(buildAnomalyTopText(solution.name, worstResults));
    }

    console.log('');

    const fullReport = buildFullReport({
        categoryResults,
        allResults,
        solutions: SOLUTIONS,
        totalCaseCount,
        elapsedMilliseconds,
        threeRevision: THREE.REVISION,
    });
    const anomaliesReport = buildAnomaliesReport({
        allResults,
        solutions: SOLUTIONS,
        executedAt: fullReport.executedAt,
        threeRevision: THREE.REVISION,
    });

    saveReport(reportDirectory, 'latest-full.json', fullReport);
    saveReport(reportDirectory, 'latest-anomalies.json', anomaliesReport);
}

main();
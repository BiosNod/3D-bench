/**
 * Дифференциальный набор lookAt в формате node:test для среды разработки.
 *
 * Файл назван *.test.js и использует describe/it + assert — именно по этим
 * признакам IDE распознают тесты и показывают их в панели Test Explorer.
 * Запуск: npm run test:unit, или кнопкой в IDE, или node --test.
 *
 * Структура соответствует отчёту lookAt.cli.js:
 * - каждая категория (fixed, gridSweep, ...) — отдельная группа describe;
 * - каждый сценарий категории — отдельный тест it;
 * - зелёный тест = решение совпало с эталоном (PASS) или попало в
 *   допустимую зону (WARN, выводится в консоль с деталями);
 * - красный тест = FAIL — расхождение с встроенным Object3D.lookAt
 *   больше порога, ровно то, что показывает таблица lookAt.cli.js.
 *
 * Помимо кейсов набор проверяет инварианты (общее число сценариев,
 * отсутствие дубликатов) и в конце собирает полную отчётность через
 * reporting.js — сводную таблицу, топ-аномалий и JSON-файлы, то есть
 * запуск из IDE даёт те же отчёты, что и npm test.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createAllScenarios } from './scenarioFactory.js';
import { runScenario, summarizeResults } from './testSuite.js';
import { checkScenarioUniqueness } from './uniqueness.js';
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

/**
 * Опции прогона берутся из переменных окружения (CLI-флаги здесь
 * невозможны — их разбирает сам node --test, а env легко задаётся
 * в конфигурации запуска IDE): LOOKAT_CATEGORIES, LOOKAT_LIMIT,
 * LOOKAT_REPORT_DIR, см. options.js.
 */
const RUN_OPTIONS = parseRunOptions({ env: process.env });

/**
 * Полный набор сценариев и набор после применения опций фильтрации.
 */
const ALL_CATEGORIES = createAllScenarios();
const RUN_CATEGORIES = applyCategoryOptions(ALL_CATEGORIES, RUN_OPTIONS);

/**
 * Ожидаемое общее число сценариев полного набора (должно расти только
 * вместе с намеренным расширением фабрики сценариев).
 */
const EXPECTED_TOTAL_SCENARIOS = ALL_CATEGORIES
    .reduce((sum, category) => sum + category.cases.length, 0);

/**
 * Папка JSON-отчётов — общая с CLI-раннером lookAt.cli.js.
 */
const REPORT_DIRECTORY = RUN_OPTIONS.reportDir
    ?? join(dirname(fileURLToPath(import.meta.url)), 'report');

/**
 * Результаты прогона всех кейсов, собранные по категориям.
 * Заполняется тестами кейсов и потребляется финальным тестом отчётности.
 */
const collectedCategoryResults = [];

/**
 * Создаёт тест-функцию одного сценария: прогон, проверка эталона
 * и решения, запись результата в общий массив для отчётности.
 * @param {object} category - категория сценария
 * @param {object} scenario - сценарий
 * @returns {() => void} тест-функция node:test
 */
function createScenarioTest(category, scenario) {
    return () => {
        const result = runScenario(scenario, SOLUTIONS);
        const builtIn = result.builtIn;
        const solution = result.lookAtCustom;

        collectedCategoryResults.push({ categoryName: category.name, result });

        // Эталон обязан проходить сценарий — иначе сломан сам набор
        assert.equal(
            builtIn.grade,
            'PASS',
            `эталон lookAt: ${builtIn.grade}`
        );

        // FAIL = расхождение решения с эталоном, как в таблице lookAt.cli.js
        assert.notEqual(
            solution.grade,
            'FAIL',
            `lookAtCustom: ${solution.grade} — `
            + `кватернион ${solution.quaternionError?.toExponential(2)}, `
            + `крен ${solution.rollError?.toExponential(2)}`
        );

        // WARN — допустимая зона (вертикальные цели и т.п.), тест зелёный,
        // но предупреждение видно в выводе
        if (solution.grade === 'WARN')
            console.log(
                `[WARN] ${category.name}/${scenario.name}: `
                + `кватернион ${solution.quaternionError?.toExponential(2)}, `
                + `крен ${solution.rollError?.toExponential(2)}`
            );
    };
}

describe(`lookAt: дифференциальный набор (${EXPECTED_TOTAL_SCENARIOS} сценариев)`, () => {
    for (const category of RUN_CATEGORIES) {
        describe(category.name, () => {
            for (const scenario of category.cases)
                it(scenario.name, createScenarioTest(category, scenario));
        });
    }

    describe('инварианты набора', () => {
        it('общее число сценариев соответствует ожидаемому', () => {
            assert.equal(EXPECTED_TOTAL_SCENARIOS, ALL_CATEGORIES
                .reduce((sum, category) => sum + category.cases.length, 0));
        });

        it('все сценарии уникальны (нет дубликатов сцен и имён)', () => {
            const uniqueness = checkScenarioUniqueness();

            assert.equal(uniqueness.duplicateScenes, 0, 'обнаружены дубликаты сцен');
            assert.equal(uniqueness.duplicateNames, 0, 'обнаружены дубликаты имён');
        });
    });

    it('сводная отчётность: таблица, топ-аномалий, JSON-файлы', () => {
        // Группируем собранные результаты кейсов по категориям и агрегируем
        const categoryResults = [...collectedCategoryResults
            .reduce((map, entry) => {
                if (!map.has(entry.categoryName))
                    map.set(entry.categoryName, []);

                map.get(entry.categoryName).push(entry.result);
                return map;
            }, new Map())]
            .map(([categoryName, results]) => ({
                categoryName,
                ...summarizeResults(results, SOLUTIONS),
                results,
            }));

        const allResults = categoryResults.flatMap((category) => category.results);
        const totalCaseCount = allResults.length;
        const startedAt = Date.now();

        // Таблица и топ-аномалий — в консоль (видно в выводе запуска IDE)
        console.log('\n' + buildSummaryTable(categoryResults, SOLUTIONS));

        console.log('Аномалии относительно встроенного lookAt:');

        for (const solution of SOLUTIONS) {
            const worstResults = collectWorstResults(allResults, solution.name);

            console.log(buildAnomalyTopText(solution.name, worstResults));
        }

        // JSON-отчёты — те же файлы, что пишет npm test
        const fullReport = buildFullReport({
            categoryResults,
            allResults,
            solutions: SOLUTIONS,
            totalCaseCount,
            elapsedMilliseconds: Date.now() - startedAt,
            threeRevision: THREE.REVISION,
        });
        const anomaliesReport = buildAnomaliesReport({
            allResults,
            solutions: SOLUTIONS,
            executedAt: fullReport.executedAt,
            threeRevision: THREE.REVISION,
        });

        saveReport(REPORT_DIRECTORY, 'latest-full.json', fullReport);
        saveReport(REPORT_DIRECTORY, 'latest-anomalies.json', anomaliesReport);

        // При полном прогоне (без фильтрации) количество обязано совпадать;
        // при прогоне с LOOKAT_CATEGORIES/LOOKAT_LIMIT оно меньше намеренно
        if (!RUN_OPTIONS.categories && !RUN_OPTIONS.limit)
            assert.equal(totalCaseCount, EXPECTED_TOTAL_SCENARIOS);
    });
});
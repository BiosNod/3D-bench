/**
 * Эксперимент стабильности классификации фузза: доли PASS/WARN/FAIL
 * при разных сидах и размерах выборки.
 * Запуск из корня workspace: node rotation-eye/tests/verifyFuzzStability.js
 */

import { buildRandomFuzzCases } from './scenarioFactory.js';
import { runScenario } from './testSuite.js';
import { SOLUTIONS } from './solutions.js';

function runExperiment(caseCount, seed) {
    const results = buildRandomFuzzCases(caseCount, seed).map((scenario) => runScenario(scenario, SOLUTIONS));
    const stats = Object.fromEntries(SOLUTIONS.map((solution) => [solution.name, { PASS: 0, WARN: 0, FAIL: 0 }]));

    for (const result of results)
        for (const solution of SOLUTIONS)
            stats[solution.name][result[solution.name].grade]++;

    const summarize = (solutionStats) => Object.entries(solutionStats)
        .map(([grade, count]) => `${grade} ${(count / results.length * 100).toFixed(1)}%`)
        .join(', ');

    console.log(`fuzz n=${caseCount} seed=${seed}`);

    for (const solution of SOLUTIONS)
        console.log(`  ${solution.name}: ${summarize(stats[solution.name])}`);
}

for (const seed of [12345, 999, 77777])
    runExperiment(1000, seed);

runExperiment(2000, 12345);
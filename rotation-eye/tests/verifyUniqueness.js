/**
 * CLI-проверка уникальности сценариев дифференциального набора.
 *
 * Запуск из корня проекта: npm run test:uniqueness
 * Логика проверки вынесена в модуль uniqueness.js (единый источник
 * правды для CLI и для обёртки node:test lookAt.test.js).
 */

import { checkScenarioUniqueness } from './uniqueness.js';

const result = checkScenarioUniqueness();

console.log(`Всего сценариев: ${result.total}`);
console.log(`Уникальных сцен: ${result.uniqueScenes}`);
console.log(`Дубликатов сцен: ${result.duplicateScenes}`);
console.log(`Дубликатов имён: ${result.duplicateNames}`);

for (const duplicate of result.duplicates.slice(0, 5)) {
    console.log('\nДубль ключа:', duplicate.key);
    for (const name of duplicate.names)
        console.log('  -', name);
}
/**
 * Модуль проверки уникальности сценариев дифференциального набора.
 *
 * Два кейса считаются дубликатами, если у них идентична вся геометрия
 * сцены: позиции, повороты, up, масштабы, порядок Эйлера, родительская
 * иерархия и цель. Для каждого сценария строится канонический ключ,
 * по которому и обнаруживаются повторения.
 *
 * Модуль используется двумя потребителями: CLI-проверкой
 * (verifyUniqueness.js, npm run test:uniqueness) и обёрткой node:test
 * (lookAt.test.js), чтобы логика существовала в единственном месте.
 */

import * as THREE from 'three';
import { createAllScenarios } from './scenarioFactory.js';

/**
 * Строит канонический ключ сцены из объекта и цели.
 * Ключ включает полную геометрию объекта, его родителей и цель.
 * @param {{object: object, target: object}} scene - сцена сценария
 * @returns {string} канонический ключ сцены
 */
function buildSceneKey(scene) {
    const { object, target } = scene;
    const parts = [];

    parts.push(`object.position=${object.position.toArray().join('|')}`);
    parts.push(`object.quaternion=${object.quaternion.toArray().join('|')}`);
    parts.push(`object.up=${object.up.toArray().join('|')}`);
    parts.push(`object.scale=${object.scale.toArray().join('|')}`);
    parts.push(`object.eulerOrder=${object.rotation.order}`);
    parts.push(`target=${target.toArray().join('|')}`);

    const parents = [];
    let parent = object.parent;

    while (parent) {
        parents.push([
            `p.position=${parent.position.toArray().join('|')}`,
            `p.quaternion=${parent.quaternion.toArray().join('|')}`,
            `p.scale=${parent.scale.toArray().join('|')}`,
        ].join(';'));
        parent = parent.parent;
    }

    parts.push(`parents=${parents.join('>')}`);

    return parts.join('#');
}

/**
 * Проверяет уникальность всех сценариев набора.
 * @returns {{total: number, uniqueScenes: number, duplicateScenes: number,
 *     duplicateNames: number, duplicates: {key: string, names: string[]}[]}}
 *     агрегаты проверки и список найденных дублей
 */
export function checkScenarioUniqueness() {
    const keyToNames = new Map();
    const nameToKey = new Map();
    let total = 0;

    for (const category of createAllScenarios()) {
        for (const scenario of category.cases) {
            total++;
            const key = buildSceneKey(scenario.createCase(THREE));

            if (!keyToNames.has(key))
                keyToNames.set(key, []);

            keyToNames.get(key).push(scenario.name);
            nameToKey.set(scenario.name, key);
        }
    }

    const duplicateKeys = [...keyToNames.entries()]
        .filter(([, names]) => names.length > 1)
        .map(([key, names]) => ({ key, names }));

    return {
        total,
        uniqueScenes: keyToNames.size,
        duplicateScenes: duplicateKeys.length,
        duplicateNames: total - nameToKey.size,
        duplicates: duplicateKeys,
    };
}
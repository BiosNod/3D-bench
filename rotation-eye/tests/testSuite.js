/**
 * Прогон дифференциальных тестов lookAt.
 *
 * Раннер универсален: он не знает о конкретных реализациях lookAt,
 * а принимает список решений { name, apply }, собранный вызывающим
 * кодом из текущей кодовой базы (см. lookAt.cli.js). Для каждого сценария
 * строятся независимые копии сцены: эталон (встроенный Object3D.lookAt)
 * и по одной копии на решение. Результат каждого решения сравнивается
 * с эталоном по трём метрикам: угловая ошибка кватернионов, ошибка
 * направления взгляда (+Z) и ошибка закрутки (+Y).
 */

import * as THREE from 'three';
import {
    classifyError,
    directionAngularError,
    quaternionAngularError,
    worstGrade,
} from './orientationMetrics.js';

const ZERO_VECTOR = Object.freeze({ x: 0, y: 0, z: 0 });
const FORWARD_AXIS = Object.freeze({ x: 0, y: 0, z: 1 });
const UP_AXIS = Object.freeze({ x: 0, y: 1, z: 0 });

/**
 * Вычисляет ожидаемое направление взгляда: от мировой позиции объекта
 * к цели. Если цель совпадает с позицией объекта, направление не
 * существует и возвращается null (эталон в этом случае смотрит вдоль +Z).
 * @param {object} object - объект Three.js
 * @param {object} target - мировая цель
 * @returns {object | null} единичный вектор направления или null
 */
function computeExpectedForward(object, target) {
    const worldPosition = object.getWorldPosition(new THREE.Vector3());
    const direction = target.clone().sub(worldPosition);
    const lengthSquared = direction.lengthSq();

    if (lengthSquared <= 1e-24)
        return null;

    return direction.normalize();
}

/**
 * Измеряет фактические мировые оси объекта после применения поворота.
 * @param {object} object - объект Three.js
 * @returns {{forward: object, up: object, quaternion: object}} оси и мировой кватернион
 */
function measureObjectAxes(object) {
    const worldQuaternion = object.getWorldQuaternion(new THREE.Quaternion());

    return {
        forward: new THREE.Vector3(FORWARD_AXIS.x, FORWARD_AXIS.y, FORWARD_AXIS.z).applyQuaternion(worldQuaternion),
        up: new THREE.Vector3(UP_AXIS.x, UP_AXIS.y, UP_AXIS.z).applyQuaternion(worldQuaternion),
        quaternion: worldQuaternion,
    };
}

/**
 * Считает метрики решения относительно эталона.
 * @param {object} solutionAxes - оси решения
 * @param {object} referenceAxes - оси эталона
 * @param {object | null} expectedForward - ожидаемое направление взгляда (null, если вырождено)
 * @returns {{aimDeviation: number | null, rollError: number, quaternionError: number}} метрики
 */
function computeSolutionMetrics(solutionAxes, referenceAxes, expectedForward) {
    const aimDeviation = expectedForward
        ? directionAngularError(solutionAxes.forward, expectedForward)
        : null;

    const rollError = directionAngularError(solutionAxes.up, referenceAxes.up);
    const quaternionError = quaternionAngularError(solutionAxes.quaternion, referenceAxes.quaternion);

    return { aimDeviation, rollError, quaternionError };
}

/**
 * Классифицирует метрики решения по порогам точности.
 * Оценка строится по расхождению с эталоном (кватернион и закрутка):
 * решение обязано повторять встроенный lookAt, а не идеальную геометрию,
 * потому что сам встроенный lookAt отклоняется от идеала на сингулярностях
 * и при не-uniform масштабе родителей.
 * @param {{rollError: number, quaternionError: number}} metrics - метрики
 * @param {object} [flags] - флаги сценария
 * @returns {{grade: string, reason: string | null}} оценка и причина
 */
function classifySolutionMetrics(metrics, flags = {}) {
    const grades = [classifyError(metrics.rollError), classifyError(metrics.quaternionError)];
    const grade = worstGrade(grades);
    let reason = null;

    if (grade !== 'PASS' && flags.nearParallel)
        reason = 'зона эпсилон-сдвига: угол up/forward в сингулярной области lookAt.';

    return { grade, reason };
}

/**
 * Выполняет один сценарий: прогоняет эталон и каждое решение на
 * независимых копиях сцены и возвращает результат сравнения.
 * @param {object} scenario - сценарий из фабрики
 * @param {{name: string, apply: Function}[]} solutions - список решений
 * @returns {object} результат прогона сценария
 */
export function runScenario(scenario, solutions) {
    const builtInScene = scenario.createCase(THREE);
    const expectedForward = computeExpectedForward(builtInScene.object, builtInScene.target);

    builtInScene.object.lookAt(builtInScene.target);
    const referenceAxes = measureObjectAxes(builtInScene.object);

    const results = {};

    for (const solution of solutions) {
        const solutionScene = scenario.createCase(THREE);

        results[solution.name] = runSolution(
            () => solution.apply(solutionScene.object, solutionScene.target),
            () => measureObjectAxes(solutionScene.object),
            referenceAxes,
            expectedForward,
            scenario.flags
        );
    }

    const builtInMetrics = computeSolutionMetrics(referenceAxes, referenceAxes, expectedForward);
    const builtInGrade = isFinite(builtInMetrics.quaternionError) ? 'PASS' : 'FAIL';

    return {
        scenarioName: scenario.name,
        description: scenario.description,
        flags: scenario.flags,
        builtIn: { status: 'ok', ...builtInMetrics, grade: builtInGrade },
        ...results,
    };
}

/**
 * Выполняет одно решение внутри сценария с защитой от исключений.
 * @param {() => void} applySolution - вызов решения
 * @param {() => object} measureAxes - измерение осей после применения
 * @param {object} referenceAxes - оси эталона
 * @param {object | null} expectedForward - ожидаемое направление взгляда
 * @param {object} flags - флаги сценария
 * @returns {object} результат решения
 */
function runSolution(applySolution, measureAxes, referenceAxes, expectedForward, flags) {
    let status = 'ok';
    let metrics = { aimDeviation: null, rollError: null, quaternionError: null };
    let classification = { grade: 'FAIL', reason: null };

    try {
        const returnValue = applySolution();

        if (returnValue === null) {
            status = 'noop';
            classification.reason = 'направление не существует — решение ничего не изменило.';
        } else {
            metrics = computeSolutionMetrics(measureAxes(), referenceAxes, expectedForward);

            if (!isFinite(metrics.quaternionError)) {
                classification.grade = 'FAIL';
                classification.reason = 'эталон или решение дали нечисловой результат (NaN).';
            } else {
                classification = classifySolutionMetrics(metrics, flags);
            }
        }
    } catch (error) {
        status = `throw: ${error.message}`;
        classification.reason = 'решение выбросило исключение.';
    }

    return { status, ...metrics, grade: classification.grade, reason: classification.reason };
}

/**
 * Прогоняет категорию сценариев и агрегирует результаты.
 * @param {object} category - категория сценариев
 * @param {{name: string, apply: Function}[]} solutions - список решений
 * @returns {object} сводка по категории
 */
export function runCategory(category, solutions) {
    const results = category.cases.map((scenario) => runScenario(scenario, solutions));
    const summary = summarizeResults(results, solutions);

    return { categoryName: category.name, ...summary, results };
}

/**
 * Считает агрегаты по результатам прогона.
 * @param {object[]} results - результаты сценариев
 * @param {{name: string, apply: Function}[]} solutions - список решений
 * @returns {object} агрегаты
 */
export function summarizeResults(results, solutions) {
    const methodNames = ['builtIn', ...solutions.map((solution) => solution.name)];
    const summary = { total: results.length };

    for (const methodName of methodNames) {
        const grades = { PASS: 0, WARN: 0, FAIL: 0 };
        const methodResults = [];

        for (const result of results) {
            const methodResult = result[methodName];

            grades[methodResult.grade]++;
            methodResults.push({ scenarioName: result.scenarioName, ...methodResult });
        }

        summary[methodName] = {
            ...grades,
            worstResult: methodResults
                .filter((methodResult) => methodResult.grade !== 'PASS')
                .sort((left, right) => methodResultSortKey(right) - methodResultSortKey(left)),
        };
    }

    return summary;
}

/**
 * Ключ сортировки худших результатов (максимальная метрика).
 * @param {object} methodResult - результат метода
 * @returns {number} ключ сортировки
 */
function methodResultSortKey(methodResult) {
    return Math.max(
        methodResult.rollError ?? 0,
        methodResult.quaternionError ?? 0
    );
}

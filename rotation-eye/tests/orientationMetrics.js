/**
 * Метрики сравнения ориентаций для дифференциального теста lookAt.
 *
 * Все метрики считаются в радианах. Сравнение идёт с эталоном —
 * встроенным Object3D.lookAt() из установленной версии Three.js.
 * Кватернион q и его отрицание −q описывают один и тот же поворот,
 * поэтому в угловой ошибке кватернионов используется модуль скалярного
 * произведения (double cover).
 */

export const METRIC_TOLERANCES = Object.freeze({
    PASS_MAX_RADIANS: 1e-6,
    WARN_MAX_RADIANS: 1e-3,
    FAIL_MIN_RADIANS: 1e-3,
});

/**
 * Угловая разница между двумя кватернионами (минимальная, с учётом double cover).
 *
 * Оба кватерниона перед сравнением нормируются: мировой кватернион,
 * полученный через getWorldQuaternion (matrixWorld.decompose), может быть
 * НЕ единичным — при не-uniform масштабе родителя колонки мировой матрицы
 * неортогональны, и decompose не способен извлечь из неё чистый поворот
 * (сам Three.js предупреждает об этом в комментарии к decompose). Без
 * нормировки даже сравнение кватерниона с самим собой давало бы ошибку
 * 2·acos(|q|²) ≠ 0: формула измеряла бы норму, а не различие ориентаций.
 * Деление на произведение норм убирает эту фантомную ошибку: одинаковые
 * ориентации всегда дают ровный ноль, реальные расхождения — честный угол.
 * @param {{x: number, y: number, z: number, w: number}} left - первый кватернион
 * @param {{x: number, y: number, z: number, w: number}} right - второй кватернион
 * @returns {number} угол в радианах
 */
export function quaternionAngularError(left, right) {
    const dotProduct = Math.abs(
        left.x * right.x
        + left.y * right.y
        + left.z * right.z
        + left.w * right.w
    );

    const leftNorm = Math.sqrt(
        left.x * left.x
        + left.y * left.y
        + left.z * left.z
        + left.w * left.w
    );

    const rightNorm = Math.sqrt(
        right.x * right.x
        + right.y * right.y
        + right.z * right.z
        + right.w * right.w
    );

    return 2 * Math.acos(Math.min(1, dotProduct / (leftNorm * rightNorm)));
}

/**
 * Угол между двумя направлениями.
 * @param {{x: number, y: number, z: number}} actual - фактическое направление (не обязательно единичное)
 * @param {{x: number, y: number, z: number}} expected - ожидаемое направление
 * @returns {number} угол в радианах (0 при нулевом фактическом векторе — направление не определено)
 */
export function directionAngularError(actual, expected) {
    const actualLength = Math.sqrt(
        actual.x * actual.x
        + actual.y * actual.y
        + actual.z * actual.z
    );

    if (actualLength <= 1e-30)
        return 0;

    const expectedLength = Math.sqrt(
        expected.x * expected.x
        + expected.y * expected.y
        + expected.z * expected.z
    );

    if (expectedLength <= 1e-30)
        return 0;

    let dotProduct = (
        actual.x * expected.x
        + actual.y * expected.y
        + actual.z * expected.z
    ) / (actualLength * expectedLength);

    dotProduct = Math.max(-1, Math.min(1, dotProduct));

    return Math.acos(dotProduct);
}

/**
 * Классифицирует метрику по порогам точности.
 * @param {number} errorRadians - ошибка в радианах
 * @returns {'PASS' | 'WARN' | 'FAIL'} оценка
 */
export function classifyError(errorRadians) {
    if (errorRadians <= METRIC_TOLERANCES.PASS_MAX_RADIANS)
        return 'PASS';

    if (errorRadians <= METRIC_TOLERANCES.WARN_MAX_RADIANS)
        return 'WARN';

    return 'FAIL';
}

/**
 * Худшая оценка из набора.
 * @param {string[]} grades - оценки ('PASS' | 'WARN' | 'FAIL')
 * @returns {'PASS' | 'WARN' | 'FAIL'} худшая оценка
 */
export function worstGrade(grades) {
    if (grades.includes('FAIL'))
        return 'FAIL';

    if (grades.includes('WARN'))
        return 'WARN';

    return 'PASS';
}

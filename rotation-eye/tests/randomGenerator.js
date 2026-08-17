/**
 * Детерминированный генератор псевдослучайных чисел (mulberry32).
 *
 * Фузз-сценарии используют этот генератор, чтобы при одинаковом сиде
 * каждый прогон тестов давал идентичный набор случайных сцен
 * (воспроизводимость результатов).
 */

/**
 * Создаёт генератор случайных чисел на основе сида.
 * @param {number} seed - целочисленный сид
 * @returns {() => number} функция, возвращающая числа в диапазоне [0, 1)
 */
export function mulberry32(seed) {
    let state = seed >>> 0;

    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let value = state;

        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);

        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

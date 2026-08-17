/**
 * Фабрика сценариев дифференциального теста lookAt.
 *
 * Каждый сценарий — это фабрика createCase(THREE), которая строит СВЕЖУЮ
 * сцену (объект, родительскую иерархию, цель) для одного прогона.
 * Раннер вызывает фабрику трижды: для встроенного lookAt, для
 * матрично-кватернионного решения и для эйлерова решения, поэтому
 * сценарии обязаны быть чистыми и не хранить состояние между вызовами.
 *
 * Сценарии покрывают: классические позиции из README, сферические сетки,
 * оси и плоскости, сингулярности (цель в точке объекта, цель строго
 * над/под, почти параллельные up и forward), произвольные up-векторы,
 * начальные повороты, родительские иерархии, масштабы, экстремальные
 * координаты, порядки Эйлера, орбиту камеры как в приложении и
 * детерминированный случайный фузз.
 */

import { mulberry32 } from './randomGenerator.js';

const GRID_SWEEP = Object.freeze({
    azimuthStepCount: 12,
    polarStepCount: 12,
    radii: [10],
    objectOffsets: [[0, 3, 0]],
});

const ORBIT_SWEEP = Object.freeze({
    radii: [10],
    polarStepCount: 17,
    azimuthStepCount: 16,
    eyePosition: [0, 3, 0],
    eyeScale: 0.01,
});

const FUZZ_CASE_COUNT = 1000;
const FUZZ_SEED = 12345;

const EULER_ORDERS = ['YXZ', 'ZXY', 'YZX', 'XZY', 'ZYX'];

const PARALLEL_PROBE_ANGLES = [1e-12, 1e-9, 1e-7, 1e-6, 5e-5, 9e-5, 1.1e-4, 2e-4, 1e-3];

const CUSTOM_UP_VECTORS = [
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [-1, 0, 0],
    [0.5773502691896258, 0.5773502691896258, 0.5773502691896258],
    [-0.5, 0.7071067811865476, 0.5],
    [0, 0, 5],
    [0, 0, 0],
];

const NEAR_EYE_OFFSETS = [1e-12, 1e-10, 1e-8, 1e-6, 1e-4, 1e-2];

/**
 * Строит сцену из конфигурации: иерархию родителей, сам объект и цель.
 * Конфигурация содержит только примитивы (массивы, числа, строки),
 * поэтому сценарии безопасно клонировать между прогонами.
 * @param {object} THREE - модуль Three.js
 * @param {object} config - конфигурация сцены
 * @param {number[]} config.objectPosition - локальная позиция объекта
 * @param {number[]} config.targetPosition - мировая позиция цели
 * @param {number[]} [config.up] - up-вектор объекта
 * @param {number[]} [config.initialQuaternion] - начальный кватернион объекта [x, y, z, w]
 * @param {number[]} [config.objectScale] - масштаб объекта [x, y, z]
 * @param {string} [config.eulerOrder] - порядок Эйлера объекта
 * @param {object[]} [config.parentChain] - родители от внешнего к внутреннему
 * @param {number[]} [config.parentChain[].position] - позиция родителя
 * @param {number[]} [config.parentChain[].rotation] - углы Эйлера родителя [x, y, z]
 * @param {number[]} [config.parentChain[].scale] - масштаб родителя [x, y, z]
 * @returns {{object: object, target: object}} объект и цель
 */
function buildObjectScene(THREE, config) {
    const root = new THREE.Object3D();
    let currentParent = root;

    for (const parentConfig of config.parentChain ?? []) {
        const parentObject = new THREE.Object3D();

        if (parentConfig.position)
            parentObject.position.set(...parentConfig.position);

        if (parentConfig.rotation)
            parentObject.rotation.set(...parentConfig.rotation);

        if (parentConfig.scale)
            parentObject.scale.set(...parentConfig.scale);

        currentParent.add(parentObject);
        currentParent = parentObject;
    }

    const object = new THREE.Object3D();
    object.position.set(...config.objectPosition);

    if (config.up)
        object.up.set(...config.up);

    if (config.initialQuaternion)
        object.quaternion.set(...config.initialQuaternion);

    if (config.objectScale)
        object.scale.set(...config.objectScale);

    if (config.eulerOrder)
        object.rotation.order = config.eulerOrder;

    currentParent.add(object);
    root.updateMatrixWorld(true);

    const target = new THREE.Vector3(...config.targetPosition);

    return { object, target };
}

/**
 * Создаёт единичный случайный вектор равномерно по сфере.
 * @param {() => number} random - источник случайных чисел [0, 1)
 * @returns {number[]} единичный вектор [x, y, z]
 */
function randomUnitVector(random) {
    const z = 1 - 2 * random();
    const azimuth = 2 * Math.PI * random();
    const radius = Math.sqrt(1 - z * z);

    return [radius * Math.cos(azimuth), z, radius * Math.sin(azimuth)];
}

/**
 * Создаёт сценарий-обёртку с общими флагами интерпретации.
 * @param {string} name - имя сценария
 * @param {object} flags - флаги интерпретации результата
 * @param {(THREE: object) => {object: object, target: object}} createCase - фабрика сцены
 * @param {string} [description] - человекочитаемое описание
 * @returns {object} сценарий
 */
function makeCase(name, flags, createCase, description = '') {
    return { name, flags, createCase, description };
}

/**
 * Сценарии из README и классические позиции: глаз в (0, 3, 0),
 * цели по всем октантам, осям и плоскостям.
 * @returns {object[]} массив сценариев
 */
function buildFixedCases() {
    const eyePosition = [0, 3, 0];
    const targetPositions = [
        [5, 5, 5], [5, 5, -5], [-5, 5, 5], [-5, 5, -5],
        [5, 3, 5], [5, 3, -5], [-5, 3, 5], [-5, 3, -5],
        [5, 1, 5], [5, 1, -5], [-5, 1, 5], [-5, 1, -5],
        [5, 0, 0], [-5, 0, 0], [0, 10, 0], [0, -5, 0],
        [0, 0, 0],
        [1, 3, 1], [-1, 3, -1], [0.001, 3, 0.001], [10, 10, 10],
        [0.5, 3.001, 0.5], [3, 4, 1], [-3, 4, 2], [2, -1, 7],
    ];

    return targetPositions.map((targetPosition) => makeCase(
        `fixed/target=(${targetPosition.join(',')})`,
        {},
        (THREE) => buildObjectScene(THREE, { objectPosition: eyePosition, targetPosition }),
        'Классическая позиция глаза из README, цель в фиксированной точке.'
    ));
}

/**
 * Сферическая развёртка: азимут, полярный угол (без ровных полюсов),
 * несколько радиусов и смещений глаза. Тысячи комбинаций.
 * @returns {object[]} массив сценариев
 */
function buildGridSweepCases() {
    const { azimuthStepCount, polarStepCount, radii, objectOffsets } = GRID_SWEEP;
    const cases = [];

    for (const [offsetX, offsetY, offsetZ] of objectOffsets)
        for (const radius of radii)
            for (let polarIndex = 0; polarIndex < polarStepCount; polarIndex++) {
                const polarAngle = 0.05 + polarIndex * (Math.PI - 0.1) / (polarStepCount - 1);

                for (let azimuthIndex = 0; azimuthIndex < azimuthStepCount; azimuthIndex++) {
                    const azimuthAngle = azimuthIndex * 2 * Math.PI / azimuthStepCount;
                    const targetPosition = [
                        offsetX + radius * Math.sin(polarAngle) * Math.cos(azimuthAngle),
                        offsetY + radius * Math.cos(polarAngle),
                        offsetZ + radius * Math.sin(polarAngle) * Math.sin(azimuthAngle),
                    ];

                    cases.push(makeCase(
                        `grid/r=${radius}_pol=${(polarAngle * 180 / Math.PI).toFixed(1)}°_az=${(azimuthAngle * 180 / Math.PI).toFixed(1)}°_off=(${offsetX},${offsetY},${offsetZ})`,
                        {},
                        (THREE) => buildObjectScene(THREE, { objectPosition: [offsetX, offsetY, offsetZ], targetPosition }),
                        'Точка на сфере вокруг глаза, полярный угол не равен 0/90/180 градусам.'
                    ));
                }
            }

    return cases;
}

/**
 * Цели ровно на осях и в координатных плоскостях, включая цель
 * строго над и строго под глазом (сингулярности lookAt).
 * @returns {object[]} массив сценариев
 */
function buildAxisAndPlaneCases() {
    const eyePosition = [0, 3, 0];
    const targetPositions = [
        [0, 13, 0], [0, -7, 0], [10, 3, 0], [-10, 3, 0],
        [0, 3, 10], [0, 3, -10], [7, 13, 0], [0, 13, 7],
        [7, 0, 3], [0, -4, 5], [0, 0.0001, 0], [0, 6, 0],
        [0.0001, 3, 0], [0, 3, 0.0001], [1e-7, 3, 0], [0, 3, 1e-7],
    ];

    return targetPositions.map((targetPosition) => makeCase(
        `axis/target=(${targetPosition.join(',')})`,
        {},
        (THREE) => buildObjectScene(THREE, { objectPosition: eyePosition, targetPosition }),
        'Цель на оси или в плоскости, включая строго вертикальные направления.'
    ));
}

/**
 * Сингулярности: цель в точке объекта, цель в непосредственной близости,
 * и зондирование углов «почти параллельно up» вокруг порога эпсилон-сдвига.
 * @returns {object[]} массив сценариев
 */
function buildSingularCases() {
    const cases = [];
    const eyePositions = [[0, 3, 0], [1, -2, 4], [-3, 0, 0]];

    for (const eyePosition of eyePositions) {
        cases.push(makeCase(
            `singular/eye==target at (${eyePosition.join(',')})`,
            { degenerateDirection: true },
            (THREE) => buildObjectScene(THREE, { objectPosition: eyePosition, targetPosition: eyePosition }),
            'Цель совпадает с позицией объекта: направление взгляда не существует.'
        ));

        for (const offset of NEAR_EYE_OFFSETS) {
            const targetPosition = [eyePosition[0] + offset, eyePosition[1], eyePosition[2] + offset];

            cases.push(makeCase(
                `singular/nearEye=${offset} at (${eyePosition.join(',')})`,
                {},
                (THREE) => buildObjectScene(THREE, { objectPosition: eyePosition, targetPosition }),
                'Цель на микроскопическом расстоянии от объекта.'
            ));
        }
    }

    for (const angle of PARALLEL_PROBE_ANGLES) {
        const targetPosition = [Math.sin(angle) * 10, 3 + Math.cos(angle) * 10, 0];

        cases.push(makeCase(
            `singular/nearParallel=${angle}`,
            { nearParallel: angle <= 1.1e-4 },
            (THREE) => buildObjectScene(THREE, { objectPosition: [0, 3, 0], targetPosition }),
            'Угол между up и направлением взгляда вокруг порога параллельности.'
        ));
    }

    return cases;
}

/**
 * Произвольные up-векторы: все три оси со знаком, нормированные,
 * ненормированные, нулевые. Проверяет, что решения уважают object.up.
 * @returns {object[]} массив сценариев
 */
function buildCustomUpCases() {
    const cases = [];

    for (const up of CUSTOM_UP_VECTORS) {
        const targets = [
            [5, 5, 5],
            [0, 13, 0],
            [10, 3, 0],
            [5, 13, 7],
        ];

        for (const targetPosition of targets) {
            const isDegenerate = (
                up[0] === 0 && up[1] === 0 && up[2] === 0
            );

            cases.push(makeCase(
                `up/up=(${up.join(',')})_target=(${targetPosition.join(',')})`,
                { degenerateUp: isDegenerate },
                (THREE) => buildObjectScene(THREE, { objectPosition: [0, 3, 0], up, targetPosition }),
                'Нестандартный up-вектор объекта при разных целях.'
            ));
        }
    }

    return cases;
}

/**
 * Начальные повороты объекта: решения должны перезаписывать
 * любую предыдущую ориентацию, а не добавляться к ней.
 * @returns {object[]} массив сценариев
 */
function buildInitialRotationCases() {
    const initialQuaternions = [
        [0.7071067811865476, 0, 0, 0.7071067811865476],
        [0, 0.7071067811865476, 0, 0.7071067811865476],
        [0, 0, 0.7071067811865476, 0.7071067811865476],
        [0.5, 0.5, 0.5, 0.5],
        [-0.3, 0.4, -0.5, 0.7071067811865476],
    ];
    const targets = [[5, 5, 5], [0, 13, 0], [-3, 4, 2]];

    const cases = [];

    for (const initialQuaternion of initialQuaternions)
        for (const targetPosition of targets)
            cases.push(makeCase(
                `initialRot/q=(${initialQuaternion.join(',')})_target=(${targetPosition.join(',')})`,
                {},
                (THREE) => buildObjectScene(THREE, { objectPosition: [0, 3, 0], initialQuaternion, targetPosition }),
                'Объект стартует с произвольной ориентацией.'
            ));

    return cases;
}

/**
 * Родительские иерархии: повороты, масштабы (включая не-uniform,
 * который Three.js официально не поддерживает), смещения, вложенность.
 * @returns {object[]} массив сценариев
 */
function buildParentCases() {
    const targets = [[5, 5, 5], [0, 13, 0], [-3, 4, 2]];

    const parentConfigurations = [
        { parentChain: [{ rotation: [0, Math.PI / 2, 0] }], description: 'Родитель повёрнут на 90° вокруг Y.' },
        { parentChain: [{ rotation: [Math.PI / 6, 0.3, -0.2] }], description: 'Родитель повёрнут на произвольные углы.' },
        { parentChain: [{ rotation: [0, 179 * Math.PI / 180, 0] }], description: 'Родитель почти полностью развёрнут.' },
        { parentChain: [{ rotation: [0.4, -0.8, 0.2], scale: [2, 2, 2] }], description: 'Родитель повёрнут и равномерно масштабирован.' },
        { parentChain: [{ rotation: [0.4, -0.8, 0.2], scale: [2, 1, 3] }], description: 'Родитель повёрнут и неравномерно масштабирован (не поддерживается Three.js).' },
        { parentChain: [{ position: [1, 2, 3], rotation: [0.2, -0.5, 0.3] }], description: 'Родитель смещён и повёрнут.' },
        { parentChain: [{ rotation: [0, 0, 40 * Math.PI / 180] }, { rotation: [-25 * Math.PI / 180, 0, 0] }], description: 'Два вложенных повёрнутых родителя.' },
        { parentChain: [{ scale: [2, 1, 3] }], description: 'Родитель с неравномерным масштабом без поворота.' },
        { parentChain: [{ rotation: [0.7, 0, 0] }], description: 'Родитель повёрнут, объект внутри с произвольным стартовым поворотом.' },
    ];

    const cases = [];

    for (const parentConfig of parentConfigurations)
        for (const targetPosition of targets) {
            const hasInitialQuaternion = parentConfig.parentChain.length === 1
                && parentConfig.parentChain[0].rotation
                && parentConfig.parentChain[0].rotation[0] === 0.7;

            cases.push(makeCase(
                `parent/${parentConfig.description}_target=(${targetPosition.join(',')})`,
                { hasParent: true },
                (THREE) => buildObjectScene(THREE, {
                    objectPosition: [0, 3, 0],
                    targetPosition,
                    parentChain: parentConfig.parentChain,
                    initialQuaternion: hasInitialQuaternion ? [0.5, 0.5, 0.5, 0.5] : undefined,
                }),
                parentConfig.description
            ));
        }

    return cases;
}

/**
 * Масштабы самого объекта: единичный, равномерный (как глаз в приложении —
 * 0.01), неравномерный. Масштаб не должен влиять на ориентацию.
 * @returns {object[]} массив сценариев
 */
function buildScaleCases() {
    const scales = [[0.01, 0.01, 0.01], [2, 0.5, 3], [-1, 1, 1]];
    const targets = [[5, 5, 5], [0, 13, 0]];

    const cases = [];

    for (const objectScale of scales)
        for (const targetPosition of targets)
            cases.push(makeCase(
                `scale/scale=(${objectScale.join(',')})_target=(${targetPosition.join(',')})`,
                {},
                (THREE) => buildObjectScene(THREE, { objectPosition: [0, 3, 0], objectScale, targetPosition }),
                'Различные масштабы объекта, включая отрицательный по X.'
            ));

    return cases;
}

/**
 * Экстремальные координаты: огромные позиции, огромные расстояния,
 * микро-расстояния, потеря точности при вычитании близких больших чисел.
 * @returns {object[]} массив сценариев
 */
function buildExtremeCases() {
    const cases = [];

    const extremeConfigurations = [
        { objectPosition: [1e6, 3, 1e6], targetPosition: [1e6 + 10, 3, 1e6 + 10], precisionSensitive: true },
        { objectPosition: [1e7, 3, 1e7], targetPosition: [1e7 + 10, 3, 1e7 + 10], precisionSensitive: true },
        { objectPosition: [1e7, 3, 1e7], targetPosition: [1e7 + 0.5, 3.25, 1e7 - 0.5], precisionSensitive: true },
        { objectPosition: [-1e6, -1e6, -1e6], targetPosition: [0, 0, 0], precisionSensitive: true },
        { objectPosition: [0, 3, 0], targetPosition: [1e-6, 3, 0] },
        { objectPosition: [0, 3, 0], targetPosition: [0, 3, 1e-8] },
        { objectPosition: [0, 3, 0], targetPosition: [0, 3 + 1e-9, 0] },
        { objectPosition: [1e8, 0, 0], targetPosition: [0, 0, 0], precisionSensitive: true },
    ];

    for (const configuration of extremeConfigurations) {
        const { objectPosition, targetPosition } = configuration;

        cases.push(makeCase(
            `extreme/eye=(${objectPosition.join(',')})_target=(${targetPosition.join(',')})`,
            { precisionSensitive: configuration.precisionSensitive ?? false },
            (THREE) => buildObjectScene(THREE, { objectPosition, targetPosition }),
            'Экстремальные координаты с риском потери точности double.'
        ));
    }

    return cases;
}

/**
 * Порядки Эйлера: встроенный lookAt не зависит от euler-порядка,
 * решения, ставящие rotation.set, зависят.
 * @returns {object[]} массив сценариев
 */
function buildEulerOrderCases() {
    const targets = [[5, 5, 5], [0, 13, 0], [-3, 4, 2]];

    const cases = [];

    for (const eulerOrder of EULER_ORDERS)
        for (const targetPosition of targets)
            cases.push(makeCase(
                `eulerOrder/${eulerOrder}_target=(${targetPosition.join(',')})`,
                { nonDefaultEulerOrder: eulerOrder !== 'XYZ' },
                (THREE) => buildObjectScene(THREE, { objectPosition: [0, 3, 0], eulerOrder, targetPosition }),
                `Порядок Эйлера объекта ${eulerOrder}.`
            ));

    return cases;
}

/**
 * Орбита камеры, как в приложении: глаз в (0, 3, 0) с масштабом 0.01,
 * цель движется по сфере вокруг него, полярный угол проходит
 * через сингулярность 90°.
 * @returns {object[]} массив сценариев
 */
function buildCameraOrbitCases() {
    const { radii, polarStepCount, azimuthStepCount, eyePosition, eyeScale } = ORBIT_SWEEP;
    const cases = [];

    for (const radius of radii)
        for (let polarIndex = 0; polarIndex < polarStepCount; polarIndex++) {
            // Полюс 0° вырожден: все азимуты дают одну и ту же цель,
            // такие кейсы уже покрыты fixed/axis/scale категориями.
            if (polarIndex === 0)
                continue;

            const polarAngle = polarIndex * Math.PI / (polarStepCount - 1);

            for (let azimuthIndex = 0; azimuthIndex < azimuthStepCount; azimuthIndex++) {
                // Полюс 180° тоже вырожден, но sin(π) в double не равен
                // нулю, поэтому цель получает микро-отклонение от вертикали —
                // единственный кейс достаточно оставить для демонстрации
                // зоны эпсилон-сдвига матричного решения.
                if (polarIndex === polarStepCount - 1 && azimuthIndex !== 0)
                    continue;

                const azimuthAngle = azimuthIndex * 2 * Math.PI / azimuthStepCount;
                const targetPosition = [
                    eyePosition[0] + radius * Math.sin(polarAngle) * Math.cos(azimuthAngle),
                    eyePosition[1] + radius * Math.cos(polarAngle),
                    eyePosition[2] + radius * Math.sin(polarAngle) * Math.sin(azimuthAngle),
                ];

                cases.push(makeCase(
                    `orbit/r=${radius}_pol=${(polarAngle * 180 / Math.PI).toFixed(1)}°_az=${(azimuthAngle * 180 / Math.PI).toFixed(1)}°`,
                    { onOrbitSingularity: Math.abs(polarAngle - Math.PI / 2) < 1e-9 },
                    (THREE) => buildObjectScene(THREE, {
                        objectPosition: eyePosition,
                        objectScale: [eyeScale, eyeScale, eyeScale],
                        targetPosition,
                    }),
                    'Траектория OrbitControls из приложения: полярный угол проходит через 90°.'
                ));
            }
        }

    return cases;
}

/**
 * Детерминированный случайный фузз: случайные позиции, цели, up-векторы,
 * начальные повороты, родительские иерархии и масштабы.
 * @param {number} [caseCount] - число кейсов (по умолчанию FUZZ_CASE_COUNT)
 * @param {number} [seed] - сид генератора (по умолчанию FUZZ_SEED)
 * @returns {object[]} массив сценариев
 */
export function buildRandomFuzzCases(caseCount = FUZZ_CASE_COUNT, seed = FUZZ_SEED) {
    const random = mulberry32(seed);
    const cases = [];

    for (let index = 0; index < caseCount; index++) {
        const objectPosition = [
            -10 + 20 * random(),
            -10 + 20 * random(),
            -10 + 20 * random(),
        ];
        const targetDirection = randomUnitVector(random);
        const targetDistance = 0.001 + 50 * random();
        const targetPosition = [
            objectPosition[0] + targetDirection[0] * targetDistance,
            objectPosition[1] + targetDirection[1] * targetDistance,
            objectPosition[2] + targetDirection[2] * targetDistance,
        ];

        const config = { objectPosition, targetPosition };

        if (random() < 0.4) {
            const up = randomUnitVector(random);
            config.up = up;
        }

        if (random() < 0.3) {
            config.initialQuaternion = [
                -1 + 2 * random(),
                -1 + 2 * random(),
                -1 + 2 * random(),
                -1 + 2 * random(),
            ];
        }

        if (random() < 0.2)
            config.objectScale = [0.2 + 3 * random(), 0.2 + 3 * random(), 0.2 + 3 * random()];

        if (random() < 0.3) {
            config.parentChain = [
                {
                    position: [-5 + 10 * random(), -5 + 10 * random(), -5 + 10 * random()],
                    rotation: [
                        -Math.PI + 2 * Math.PI * random(),
                        -Math.PI + 2 * Math.PI * random(),
                        -Math.PI + 2 * Math.PI * random(),
                    ],
                    scale: [0.5 + 2 * random(), 0.5 + 2 * random(), 0.5 + 2 * random()],
                },
            ];
        }

        cases.push(makeCase(
            `fuzz/${index}`,
            { fuzz: true },
            (THREE) => buildObjectScene(THREE, config),
            'Случайная сцена из детерминированного генератора.'
        ));
    }

    return cases;
}

/**
 * Собирает все категории сценариев.
 * @returns {object[]} категории { name, cases }
 */
export function createAllScenarios() {
    return [
        { name: 'fixed', cases: buildFixedCases() },
        { name: 'gridSweep', cases: buildGridSweepCases() },
        { name: 'axisAndPlane', cases: buildAxisAndPlaneCases() },
        { name: 'singular', cases: buildSingularCases() },
        { name: 'customUp', cases: buildCustomUpCases() },
        { name: 'initialRotation', cases: buildInitialRotationCases() },
        { name: 'parent', cases: buildParentCases() },
        { name: 'scale', cases: buildScaleCases() },
        { name: 'extreme', cases: buildExtremeCases() },
        { name: 'eulerOrder', cases: buildEulerOrderCases() },
        { name: 'cameraOrbit', cases: buildCameraOrbitCases() },
        { name: 'randomFuzz', cases: buildRandomFuzzCases() },
    ];
}

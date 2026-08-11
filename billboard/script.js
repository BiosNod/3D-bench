import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Сцена, камера, рендерер

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);

const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
);
camera.position.set(0, 1.5, 5);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
document
    .getElementById('canvas-container')
    .appendChild(renderer.domElement);

// OrbitControls

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 1, 0);
controls.update();

const initialCameraPosition = camera.position.clone();
const initialCameraTarget = controls.target.clone();

// Освещение

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(3, 5, 4);
scene.add(dirLight);

// Сетка и оси

scene.add(new THREE.GridHelper(20, 20, 0x444466, 0x333355));
scene.add(new THREE.AxesHelper(3));

// Биллборд

function createBillboardTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Клетчатый фон
    const cell = 32;
    for (let y = 0; y < 512; y += cell) {
        for (let x = 0; x < 512; x += cell) {
            ctx.fillStyle = ((x + y) / cell) % 2 === 0 ? '#2a2a4a' : '#3a3a6a';
            ctx.fillRect(x, y, cell, cell);
        }
    }

    // Полосы
    ctx.strokeStyle = 'rgba(126,207,255,0.4)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 512; i += 64) {
        ctx.beginPath(); ctx.moveTo(0, i);
        ctx.lineTo(512, i); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(i, 0);
        ctx.lineTo(i, 512); ctx.stroke();
    }

    // Оси для наглядности
    ctx.strokeStyle = '#ff4444';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(256, 256);
    ctx.lineTo(320, 256);
    ctx.stroke();
    ctx.strokeStyle = '#44ff44';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(256, 256);
    ctx.lineTo(256, 192);
    ctx.stroke();

    // Текст
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 8;
    ctx.fillText('Этот прямоугольник', 256, 180);
    ctx.fillText('должен сохранять', 256, 230);
    ctx.fillText('свой поворот к камере', 256, 280);
    ctx.fillText('при его перемещении', 256, 330);

    return new THREE.CanvasTexture(canvas);
}

const billboard = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({
        map: createBillboardTexture(),
        side: THREE.DoubleSide,
    })
);
billboard.position.set(0, 1, 0);
scene.add(billboard);

const initialBillboardPosition = billboard.position.clone();
const initialBillboardRotation = billboard.rotation.clone();

// Состояние

let billboardEnabled = true;
let billboardMode = 'Y';

// Offset yaw модели относительно камеры на момент начала перемещения ПКМ
let dragStartRelativeYaw = 0;

// UI

document
    .getElementById('billboard-enabled')
    .addEventListener('change', (e) => {
    billboardEnabled = e.target.checked;
});

document
    .getElementById('billboard-mode')
    .addEventListener('change', (e) => {
    billboardMode = e.target.value;
});

document
    .getElementById('reset-billboard')
    .addEventListener('click', () => {
    billboard.position.copy(initialBillboardPosition);
    billboard.rotation.copy(initialBillboardRotation);
    dragStartRelativeYaw = 0;
});

document
    .getElementById('reset-cam')
    .addEventListener('click', () => {
    camera.position.copy(initialCameraPosition);
    controls.target.copy(initialCameraTarget);
    controls.update();
});

// Утилиты

function normalizeAngle(angle) {
    while (angle > Math.PI) angle -= 2 * Math.PI;
    while (angle < -Math.PI) angle += 2 * Math.PI;
    return angle;
}

function calculateCameraToModelAngle(modelPos, camPos) {
    const dx = camPos.x - modelPos.x;
    const dz = camPos.z - modelPos.z;
    return normalizeAngle(Math.atan2(dx, dz));
}

function applyBillboardY() {
    if (!billboardEnabled || billboardMode !== 'Y') return;

    const baseYaw = calculateCameraToModelAngle(billboard.position, camera.position);
    billboard.rotation.y = normalizeAngle(baseYaw + dragStartRelativeYaw);
}

// Raycasting

const raycaster = new THREE.Raycaster();
const ndcMouse = new THREE.Vector2();

function hitBillboard(clientX, clientY) {
    ndcMouse.x = (clientX / window.innerWidth) * 2 - 1;
    ndcMouse.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndcMouse, camera);
    return raycaster.intersectObject(billboard).length > 0;
}

// Взаимодействие с биллбордом

// true = тащим биллборд
let interacting = false;
// 0 = ЛКМ вращение, 2 = ПКМ перемещение
let button = -1;
let prevX = 0, prevY = 0;

renderer.domElement.addEventListener('pointerdown', (e) => {
    if (!hitBillboard(e.clientX, e.clientY)) return;

    interacting = true;
    button = e.button;
    prevX = e.clientX;
    prevY = e.clientY;

    // Отключаем OrbitControls на время взаимодействия с биллбордом
    controls.enabled = false;

    // При начале перемещения ПКМ запоминаем относительный yaw
    if (button === 2 && billboardEnabled && billboardMode === 'Y') {
        const baseYaw = calculateCameraToModelAngle(billboard.position, camera.position);
        dragStartRelativeYaw = normalizeAngle(billboard.rotation.y - baseYaw);
    }

    e.preventDefault();
    e.stopPropagation();
});

/* pointermove и pointerup на window чтобы не терять
события за пределами канваса */
window.addEventListener('pointermove', (e) => {
    if (!interacting) return;

    const dx = e.clientX - prevX;
    const dy = e.clientY - prevY;
    prevX = e.clientX;
    prevY = e.clientY;

    if (button === 0) {
        // ЛКМ: вращение биллборда
        billboard.rotation.y += dx * 0.008;
        billboard.rotation.x += dy * 0.008;
    } else if (button === 2) {
        // ПКМ: перемещение биллборда в плоскости экрана
        const moveSpeed = 0.004;

        // Векторы right и up камеры в мировых координатах
        const right = new THREE.Vector3();
        const up = new THREE.Vector3();
        // столбец 0 = right
        right.setFromMatrixColumn(camera.matrixWorld, 0);
        // столбец 1 = up
        up.setFromMatrixColumn(camera.matrixWorld, 1);

        // Мышь вправо → объект вправо (вдоль right камеры)
        // Мышь вверх → объект вверх (вдоль up камеры)
        billboard.position.addScaledVector(right, dx * moveSpeed);
        billboard.position.addScaledVector(up, -dy * moveSpeed);

        // Применяем billboard при перемещении
        applyBillboardY();
    }

    e.preventDefault();
});

window.addEventListener('pointerup', (e) => {
    if (!interacting) return;

    interacting = false;
    button = -1;

    // Возвращаем OrbitControls
    controls.enabled = true;

    e.preventDefault();
});

// Блокируем контекстное меню
renderer
    .domElement
    .addEventListener(
        'contextmenu',
        (e) => e.preventDefault()
    );

// Обновление UI

const objPosEl = document.getElementById('obj-pos');
const objRotEl = document.getElementById('obj-rot');
const camPosEl = document.getElementById('cam-pos');
const camRotEl = document.getElementById('cam-rot');

function updateUI() {
    const p = billboard.position;
    const r = billboard.rotation;
    objPosEl.textContent = `X:${p.x.toFixed(2)}  Y:${p.y.toFixed(2)}  Z:${p.z.toFixed(2)}`;
    objRotEl.textContent =
        `RX:${THREE.MathUtils.radToDeg(r.x).toFixed(1)}°  ` +
        `RY:${THREE.MathUtils.radToDeg(r.y).toFixed(1)}°  ` +
        `RZ:${THREE.MathUtils.radToDeg(r.z).toFixed(1)}°`;

    const cp = camera.position;
    const cr = camera.rotation;
    camPosEl.textContent = `X:${cp.x.toFixed(2)}  Y:${cp.y.toFixed(2)}  Z:${cp.z.toFixed(2)}`;
    camRotEl.textContent =
        `RX:${THREE.MathUtils.radToDeg(cr.x).toFixed(1)}°  ` +
        `RY:${THREE.MathUtils.radToDeg(cr.y).toFixed(1)}°  ` +
        `RZ:${THREE.MathUtils.radToDeg(cr.z).toFixed(1)}°`;
}

// Цикл рендеринга

function animate() {
    requestAnimationFrame(animate);
    controls.update();
    updateUI();
    renderer.render(scene, camera);
}

// Resize

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();

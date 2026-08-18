import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Путь к папке проекта (этот файл лежит в корне ragdoll-vrm)
const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));

// MIME-типы для статических файлов, которые раздаёт встроенный HTTP-сервер
const MIME_TYPES = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.glb': 'model/gltf-binary',
	'.hdr': 'application/octet-stream',
	'.bin': 'application/octet-stream',
	'.wasm': 'application/wasm',
	'.woff2': 'font/woff2',
	'.ico': 'image/x-icon',
	'.svg': 'image/svg+xml',
	'.txt': 'text/plain',
	'.cube': 'text/plain',
	'.3dl': 'text/plain',
	'.hex': 'application/octet-stream',
};

/**
 * Статический сервер проекта на localhost.
 * ES-модули, importmap, worker'ы и XHR не работают с протоколом file://
 * в современном Chromium (CORS: origin 'null'), поэтому страница сайта phy
 * отдаётся через http://127.0.0.1 на случайном порту — ровно так же,
 * как сайт работает в обычном браузере.
 */
const createStaticServer = () => {

	const server = http.createServer((request, response) => {

		// Путь из URL декодируем и приводим к каноническому виду
		let urlPath = decodeURIComponent(request.url.split('?')[0]);
		if (urlPath.endsWith('/')) urlPath += 'index.html';

		// Собираем абсолютный путь и жёстко следим, чтобы он не вышел за пределы проекта
		const filePath = path.normalize(path.join(PROJECT_ROOT, urlPath));
		if (!filePath.startsWith(PROJECT_ROOT + path.sep)) {
			response.writeHead(403);
			response.end('Forbidden');
			return;
		}

		fs.readFile(filePath, (error, data) => {
			if (error) {
				response.writeHead(404);
				response.end('Not Found');
				return;
			}
			response.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream' });
			response.end(data);
		});
	});

	// Порт 0 — операционная система сама выдаст свободный порт
	return new Promise((resolve) => {
		server.listen(0, '127.0.0.1', () => {
			const port = server.address().port;
			console.log(`[main] static server: http://127.0.0.1:${port}`);
			resolve(`http://127.0.0.1:${port}/index.html`);
		});
	});
};

/** @type {BrowserWindow | null} */
let mainWindow = null;

/**
 * Создание главного окна приложения: страница оболочки сайта phy
 * загружается как чистые ESM-модули (importmap) со встроенного
 * HTTP-сервера localhost.
 */
const createWindow = (appUrl) => {

	mainWindow = new BrowserWindow({
		width: 1440,
		height: 900,
		title: 'PHY',
		backgroundColor: '#101018',
		webPreferences: {
			preload: path.join(PROJECT_ROOT, 'preload.cjs'),
			nodeIntegration: true,
			contextIsolation: false,
			sandbox: false,
			spellcheck: false,
		},
	});

	mainWindow.loadURL(appUrl);

	// Прокидываем консоль рендерера (ошибки/варнинги демо) в stdout процесса,
	// чтобы видеть их при запуске через npm start без открытия DevTools
	mainWindow.webContents.on('console-message', (event) => {
		const { level, message, lineNumber, sourceId } = event;
		console.log(`[renderer:${level}] ${message} (${sourceId}:${lineNumber})`);
	});

	// Окно закрыто — освобождаем ссылку (приложение завершится по событию ниже)
	mainWindow.on('closed', () => {
		mainWindow = null;
	});
};

// Приложение готово — поднимаем статический сервер и создаём окно
app.whenReady().then(async () => {

	const appUrl = await createStaticServer();
	createWindow(appUrl);

	// На macOS повторное создание окна при клике на иконку в доке
	app.on('activate', () => {
		if (mainWindow === null) createWindow(appUrl);
	});
});

// Выход из приложения, когда все окна закрыты (кроме macOS)
app.on('window-all-closed', () => {
	if (process.platform !== 'darwin') app.quit();
});

// Перехватчик ошибок рендерера: uncaught exceptions и необработанные
// rejection'ы не попадают в console-message, поэтому здесь мы переносим
// их в console.error, который уже прокидывается в stdout процесса.
window.addEventListener('error', (event) => {
	console.error(`[uncaught] ${event.message} (${event.filename}:${event.lineno})`);
});
window.addEventListener('unhandledrejection', (event) => {
	console.error('[unhandledrejection]', event.reason);
});
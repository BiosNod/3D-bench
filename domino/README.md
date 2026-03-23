# Domino Effect Simulation

Приложение симулирует эффект домино с использованием Three.js и физической эмуляции.

## Задача

Создать на Three.js приложение, которое:

1. Расставляет **ровно 50 доминошек** друг за другом
2. Доминошки расположены **не по прямой линии**, а с небольшим углом (извилистая линия)
3. Имеет кнопку **Старт**, которая толкает первую доминошку
4. Эффект домино работает **исключительно на эмуляции физики** (реалистичное падение, столкновения, передача импульса)

## Примеры

|                       |                       |
|-----------------------|-----------------------|
| ![img1](img/img1.jpg) | ![img2](img/img2.jpg) |


---

## Technical Requirements

- You need to use Three.js
- Install the main packages using `npm install electron@latest three@latest`
- Do NOT use heavy frameworks unless necessary.
- Use `"type": "module"` in `package.json`
- Use `nodeIntegration: true` and `contextIsolation: false` in `main.js` to avoid any `IPC`
- `main.js` must load `index.html`
- `index.html` must load `ESM` app code just using `require('./app.js')`, it's not a mistake, this is a special hybrid `ESM` + `CJS` loader from `node` instead of `chromium`, that allow to avoid any `importmap` to use `node_modules`, just write imports inside app code and have fun, renderer process have full access to `node` and `node_modules` without any boilerplate!
- All scripts must be `ESM`, it's ok that `require` in `index.html` will load `ESM` script, this is a special `Electron` feature.

---

## Структура проекта

```
domino/
├── package.json      # dependencies + "type": "module"
├── main.js           # Electron main process
├── index.html        # UI + кнопка Старт
├── app.js            # Three.js + физика домино
└── README.md         # этот файл
```

---

## Запуск

```bash
npm install
npm start
```

---

## Ожидаемое поведение

1. При запуске приложения на сцене отображаются 50 доминошек, расставленных волнообразной линией
2. Пользователь нажимает кнопку **Старт**
3. Первая доминошка получает импульс и падает
4. Запускается цепная реакция — каждая доминошка толкает следующую
5. Физика должна быть реалистичной: гравитация, столкновения, трение, передача момента импульса

# 🎮 3D Bench — Коллекция 3D проектов

Набор интерактивных 3D приложений на **Three.js** + **Electron**.

## 📦 Проекты

| Проект | Описание |
|--------|----------|
| 🐠 [Aquarium](aquarium/) | Интерактивный 3D аквариум |
| 🐦 [Angry Birds](angry-birds/) | Клон Angry Birds |
| 🐦 [Bird in Cage](bird-in-cage/) | Птичка в золотой клетке |
| 🌉 [Bridge Traffic](bridge-traffic/) | Мост с интенсивным движением |
| 🏎️ [Car Racing](car/) | Гонки с дрифт-физикой |
| 🃏 [Durak Cards](cards/) | Карточная игра Дурак |
| ♟️ [Checkers](checkers/) | 3D шашки |
| ♟️ [Chess](chess/) | 3D шахматы |
| ⏰ [Clock](clock/) | Часы |
| 🍳 [Cooking Simulator](cook/) | Симулятор готовки |
| 🁡 [Domino](domino/) | Эффект домино |
| 🎯 [Rifle Range](rifle-range/) | 3D тир |
| 👁️ [Rotation Eye](rotation-eye/) | Визуализация глаза |
| 🌌 [Solar System](solar-system/) | Солнечная система |
| 🚂 [Trains](trains/) | Симулятор столкновения поездов |

## 🛠️ Установка

```bash
npm install
```

## 🚀 Запуск

### Запуск конкретного проекта

```bash
npm start --workspace=aquarium
npm start --workspace=chess
npm start --workspace=solar-system
```

### Запуск через директорию

```bash
cd aquarium && npm start
cd chess && npm start
```

## 📋 Полезные команды

| Команда | Описание |
|---------|----------|
| `npm install` | Установить все зависимости |
| `npm start --workspace=<name>` | Запустить конкретный проект |
| `npm ls` | Показать структуру зависимостей |
| `npm update` | Обновить все зависимости |
| `npm fund` | Показать информацию о funding |

## 🏗️ Архитектура

Проекты используют **npm workspaces** — общие зависимости (`electron`, `three`) установлены один раз в корневой `node_modules`.

```
3D-bench/
├── node_modules/      # Общие зависимости
├── package.json       # Корневой workspace манифест
├── aquarium/
├── angry-birds/
├── car/
├── ...
```

Все проекты должны использовать подобный шаблон:
### package.json

```json
{
    "type": "module",
    "main": "main.js",
    "scripts": {
        "start": "electron ."
    },
    "devDependencies": {
        "electron": "latest",
        "three": "latest"
    }
}
```

## 📦 Технологии

- **[Three.js](https://threejs.org/)** — 3D графика
- **[Electron](https://www.electronjs.org/)** — десктопное приложение
- **[npm workspaces](https://docs.npmjs.com/cli/v9/using-npm/workspaces)** — управление зависимостями

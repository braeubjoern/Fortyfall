// Fortyfall desktop app: starts the bundled Fortyfall server inside the app and
// shows the game master console in a native window. A tray icon keeps the
// server reachable after the window is closed (phones and the TV still need it).
import { ApplicationMenu, BrowserWindow, Screen, Tray, Utils } from "electrobun/main";
import Electrobun from "electrobun/main";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const FIRST_PORT = Number(process.env.PORT) || 3000;
const PORT_TRIES = 10;

// Probe on IPv4: without a host Bun's net server binds "::" and fails on systems with
// IPv6 turned off, which made every port look busy. A server on "::" (dual stack) still
// occupies 0.0.0.0, so busy ports are detected either way.
function portFree(port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const probe = createServer();
		probe.once("error", () => resolve(false));
		probe.once("listening", () => probe.close(() => resolve(true)));
		probe.listen(port, "0.0.0.0");
	});
}

async function findPort(): Promise<number | null> {
	for (let p = FIRST_PORT; p < FIRST_PORT + PORT_TRIES; p++) {
		if (await portFree(p)) return p;
	}
	return null;
}

// Game state and admin PIN live in the user's app data folder, not in the app bundle.
const dataDir = Utils.paths.userData;
// The identifier changed with the GitHub owner name: take over the data of the old folder once.
// keeps the old name: the identifiers name the data folders of installed desktop apps
const OLD_ID = "io.github.bjoernbraeutigam.vibelife";
const NEW_ID = "io.github.braeubjoern.vibelife";
const oldDataDir = dataDir.split(NEW_ID).join(OLD_ID);
if (oldDataDir !== dataDir && !existsSync(dataDir) && existsSync(oldDataDir)) {
	try {
		cpSync(oldDataDir, dataDir, { recursive: true });
	} catch {}
}
mkdirSync(dataDir, { recursive: true });
process.env.STATE_FILE ??= join(dataDir, "state.json");

// Menu texts follow the language chosen in the console (read once at start).
// Without a saved language: English, like the server.
const TEXT = {
	en: {
		cantStart: "Fortyfall cannot start.",
		portsBusy: (a: number, b: number) => `Ports ${a}–${b} are all in use. Is Fortyfall already running?`,
		quitBtn: "Quit",
		windowTitle: "Fortyfall – Game Master",
		openConsole: "Open game master console",
		openDash: "Open dashboard in browser",
		copyPlay: "Copy player address",
		openData: "Open data folder",
		quit: "Quit Fortyfall",
		edit: "Edit",
		window: "Window",
		closeTitle: "Close the game master console?",
		closeDetail: "This also stops the Fortyfall server: phones and the dashboard lose the connection. The game state is saved and restored at the next start.",
		closeQuit: "Close and stop server",
		closeCancel: "Cancel",
	},
	de: {
		cantStart: "Fortyfall kann nicht starten.",
		portsBusy: (a: number, b: number) => `Die Ports ${a}–${b} sind alle belegt. Läuft Fortyfall schon?`,
		quitBtn: "Beenden",
		windowTitle: "Fortyfall – Spielleiter",
		openConsole: "Spielleiter-Konsole öffnen",
		openDash: "Dashboard im Browser öffnen",
		copyPlay: "Spieler-Adresse kopieren",
		openData: "Datenordner öffnen",
		quit: "Fortyfall beenden",
		edit: "Bearbeiten",
		window: "Fenster",
		closeTitle: "Spielleiter-Konsole schließen?",
		closeDetail: "Dabei wird auch der Fortyfall-Server beendet: Handys und Dashboard verlieren die Verbindung. Der Spielstand wird gespeichert und beim nächsten Start wiederhergestellt.",
		closeQuit: "Schließen und Server beenden",
		closeCancel: "Abbrechen",
	},
};
function savedLanguage(): "en" | "de" {
	try {
		const s = JSON.parse(readFileSync(process.env.STATE_FILE as string, "utf8"));
		const lang = s && s.settings && s.settings.language;
		return lang === "de" ? "de" : "en";
	} catch {
		return "en"; // first start
	}
}
const T = TEXT[savedLanguage()];

const port = await findPort();
if (port === null) {
	await Utils.showMessageBox({
		type: "error",
		title: "Fortyfall",
		message: T.cantStart,
		detail: T.portsBusy(FIRST_PORT, FIRST_PORT + PORT_TRIES - 1),
		buttons: [T.quitBtn],
	});
	Utils.quit(1);
	throw new Error("no free port");
}
process.env.PORT = String(port);
process.env.OPEN_BROWSER = "0";
// The server knows it runs in the desktop app (server/config.js: KIND).
process.env.FORTYFALL_DESKTOP = "1";

const require = createRequire(import.meta.url);
const server = require(join(import.meta.dir, "..", "server", "server.js"));

const localUrl = `http://localhost:${port}`;
// The address the console shows too: the game master's own one, else this computer's in the network.
const lanUrl = () => server.baseUrl(`localhost:${port}`);

let win: BrowserWindow | null = null;

// The window fits the work area of the main display, centred in it; 0 values mean unknown.
function windowFrame() {
	const area = Screen.getPrimaryDisplay().workArea;
	const width = Math.min(1180, area.width);
	const height = Math.min(860, area.height);
	if (width <= 0 || height <= 0) return { width: 1180, height: 860, x: 120, y: 80 };
	return { width, height, x: area.x + Math.floor((area.width - width) / 2), y: area.y + Math.floor((area.height - height) / 2) };
}

// Windows window icon: Electrobun does not set one, so post WM_SETICON via bun:ffi.
async function setWinIcon() {
	try {
		const { dlopen, ptr, FFIType } = await import("bun:ffi");
		const user32 = dlopen("user32.dll", {
			FindWindowW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
			LoadImageW: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.u32], returns: FFIType.ptr },
			PostMessageW: { args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.ptr], returns: FFIType.bool },
		});
		// Win32 strings are UTF-16LE, null terminated.
		const wstr = (s: string) => Buffer.from(s + "\0", "utf16le");
		const title = wstr(T.windowTitle);
		const iconFile = wstr(join(import.meta.dir, "..", "views", "assets", "app.ico"));
		const IMAGE_ICON = 1;
		const LR_LOADFROMFILE = 0x10;
		const WM_SETICON = 0x80;
		// The window may not exist yet: retry briefly.
		for (let i = 0; i < 20; i++) {
			const hwnd = user32.symbols.FindWindowW(null, ptr(title));
			if (hwnd) {
				for (const [size, which] of [[16, 0], [32, 1]] as const) {
					const hIcon = user32.symbols.LoadImageW(null, ptr(iconFile), IMAGE_ICON, size, size, LR_LOADFROMFILE);
					if (hIcon) user32.symbols.PostMessageW(hwnd, WM_SETICON, which, hIcon);
				}
				break;
			}
			await new Promise((r) => setTimeout(r, 250));
		}
	} catch (e) {
		console.warn("Could not set the window icon:", e);
	}
}

function openConsole() {
	if (win) {
		win.activate();
		return;
	}
	win = new BrowserWindow({
		title: T.windowTitle,
		url: `${localUrl}/admin`,
		frame: windowFrame(),
	});
	if (isWin) void setWinIcon();
	// Closing the console stops the whole app and with it the server, after asking.
	// will-close must be answered right away, so the close is refused first and the app
	// quits once the dialog is confirmed.
	win.on("will-close", (event: any) => {
		event.response = { allow: false };
		void confirmQuit();
	});
	win.on("close", () => {
		win = null;
	});
	// The console page answers the close question (see confirmQuit).
	win.webview.on("host-message", (event: any) => {
		let d = event?.data?.detail;
		if (typeof d === "string") {
			try {
				d = JSON.parse(d);
			} catch {}
		}
		if (d?.fortyfall === "asking") {
			pageAsked = true;
			return;
		}
		if (d?.fortyfall !== "quit") return;
		asking = false;
		quitApp();
	});
	// Links that open a new window (the dashboard and player addresses): open them in the
	// system browser instead of a second app window.
	win.webview.on("new-window-open", (event: any) => {
		const d = event?.data?.detail;
		const url = typeof d === "string" ? d : d?.url;
		if (typeof url === "string" && /^https?:\/\//.test(url)) Utils.openExternal(url);
	});
}

let asking = false; // an ask is running: page first, native box only as fallback
let pageAsked = false; // the page answered "asking": no native box

async function confirmQuit() {
	if (asking) return;
	asking = true;
	pageAsked = false;
	try {
		// Ask in the console page: the native message box would block the process, and
		// phones would hang while it is open.
		if (win) {
			if (win.isMinimized()) win.unminimize(); // closed from the taskbar: the question must be seen
			win.webview.executeJavascript(`(() => {
				if (typeof window.vlConfirm !== "function" || typeof window.__electrobunSendToHost !== "function") return;
				window.__electrobunSendToHost({ fortyfall: "asking" });
				if (window.__fortyfallAsking) return;
				window.__fortyfallAsking = true;
				window.vlConfirm(${JSON.stringify(T.closeTitle + "\n\n" + T.closeDetail)}, {
					ok: ${JSON.stringify(T.closeQuit)},
					cancel: ${JSON.stringify(T.closeCancel)},
					danger: true,
				}).then((yes) => {
					window.__fortyfallAsking = false;
					if (yes) window.__electrobunSendToHost({ fortyfall: "quit" });
				});
			})()`);
		}
		await new Promise((r) => setTimeout(r, 1500));
		if (!pageAsked) {
			// Page not loaded or hanging: fall back to the native box.
			const { response } = await Utils.showMessageBox({
				type: "warning",
				title: "Fortyfall",
				message: T.closeTitle,
				detail: T.closeDetail,
				buttons: [T.closeQuit, T.closeCancel],
				defaultId: 1,
				cancelId: 1,
			});
			if (response === 0) quitApp();
		}
	} finally {
		asking = false;
	}
}

// macOS menu bar: monochrome template icon; Windows/Linux trays get the coloured one.
// Windows needs an .ico for the tray.
const isMac = process.platform === "darwin";
const isWin = process.platform === "win32";
const tray = new Tray({
	image: isMac ? "views://assets/tray.png" : isWin ? "views://assets/tray.ico" : "views://assets/tray-color.png",
	template: isMac,
	width: isMac ? 18 : 24,
	height: isMac ? 18 : 24,
});
tray.setMenu([
	{ type: "normal", label: T.openConsole, action: "console" },
	{ type: "normal", label: T.openDash, action: "dash" },
	{ type: "normal", label: T.copyPlay, action: "copy-play" },
	{ type: "normal", label: T.openData, action: "data" },
	{ type: "separator" },
	{ type: "normal", label: T.quit, action: "quit" },
]);
tray.on("tray-clicked", (event: any) => {
	switch (event?.data?.action) {
		case "console":
			openConsole();
			break;
		case "dash":
			Utils.openExternal(`${lanUrl()}/dash`);
			break;
		case "copy-play":
			Utils.clipboardWriteText(`${lanUrl()}/play`);
			break;
		case "data":
			// Holds state.json and admin.json (delete admin.json to reset the PIN).
			Utils.openPath(dataDir);
			break;
		case "quit":
			quitApp();
			break;
		case undefined:
		case "":
			// Click on the icon itself (Windows/Linux): show the console.
			openConsole();
			break;
	}
});

// Edit roles make copy/paste and text selection work in the window on macOS.
ApplicationMenu.setApplicationMenu([
	{
		submenu: [
			{ label: T.openConsole, action: "console", accelerator: "CommandOrControl+N" },
			{ type: "separator" },
			{ role: "hide" },
			{ role: "hideOthers" },
			{ type: "separator" },
			{ role: "quit" },
		],
	},
	{
		label: T.edit,
		submenu: [
			{ role: "undo" },
			{ role: "redo" },
			{ type: "separator" },
			{ role: "cut" },
			{ role: "copy" },
			{ role: "paste" },
			{ role: "selectAll" },
		],
	},
	{
		label: T.window,
		submenu: [{ role: "minimize" }, { role: "toggleFullScreen" }, { role: "close" }],
	},
]);
ApplicationMenu.on("application-menu-clicked", (event: any) => {
	if (event?.data?.action === "console") openConsole();
});

// Quit from the dialog or the tray: save, tell the network that fortyfall.local is gone, then quit.
function quitApp() {
	server.flushSave();
	server.mdnsGoodbye(() => Utils.quit(0));
}

// Every way of quitting (dialog, tray, menu): write the latest game state first.
Electrobun.events.on("before-quit", () => server.flushSave());

// macOS: clicking the dock icon brings the console back.
Electrobun.events.on("reopen", () => openConsole());

openConsole();
console.log(`Fortyfall Desktop: server at ${localUrl}, data in ${dataDir}`);

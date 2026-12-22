// The native (Electron) window and the screen. See shared.ts.

import { internal, warnOnce } from "./shared";

// ---- Native windows (arranging windows) -------------------------------------------------

/** The parts of Electron's BrowserWindow that arranging windows uses. */
export interface NativeWindow {
	getBounds(): { x: number; y: number; width: number; height: number };
	setBounds(bounds: { x: number; y: number; width: number; height: number }): void;
	isMaximized(): boolean;
	unmaximize(): void;
	isFullScreen(): boolean;
	setFullScreen(on: boolean): void;
}

/** The Electron window of a browser window: Obsidian sets `electronWindow` on each window it opens. */
export function electronWindowOf(win: Window): NativeWindow | null {
	try {
		const native = internal<Partial<NativeWindow>>(internal<{ electronWindow: unknown }>(win)?.electronWindow);
		if (native && typeof native.setBounds === "function" && typeof native.getBounds === "function") return native as NativeWindow;
		warnOnce("window.electronWindow");
		return null;
	} catch (err) {
		warnOnce("window.electronWindow", err);
		return null;
	}
}

/** The work area (the screen minus the taskbar or dock) of the screen `native` is on, through Electron's screen module. */
export function screenWorkArea(native: NativeWindow): { x: number; y: number; width: number; height: number } | null {
	return workAreaNear(native.getBounds());
}

/** The work area of the screen `rect` is most on, or the nearest screen if it is on none (a screen since unplugged). */
export function workAreaNear(rect: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } | null {
	try {
		type Screen = { getDisplayMatching: (r: object) => { workArea: { x: number; y: number; width: number; height: number } } };
		const remote = internal<{ remote: { screen?: Screen } }>(internal<{ electron: unknown }>(window)?.electron)?.remote;
		const area = remote?.screen?.getDisplayMatching(rect)?.workArea;
		if (area && [area.x, area.y, area.width, area.height].every(Number.isFinite)) return area;
		warnOnce("electron.remote.screen");
		return null;
	} catch (err) {
		warnOnce("electron.remote.screen", err);
		return null;
	}
}

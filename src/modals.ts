import { App, Modal, Setting, requireApiVersion } from "obsidian";

/** Single-line text prompt. Resolves with the entered text, or null if cancelled. */
export function promptText(app: App, title: string, initial: string, cta = "Save"): Promise<string | null> {
	return new Promise((resolve) => {
		new PromptModal(app, title, initial, cta, resolve).open();
	});
}

/** Yes/no confirmation. Resolves true only if confirmed. */
export function confirm(app: App, title: string, message: string, cta = "Delete"): Promise<boolean> {
	return new Promise((resolve) => {
		new ConfirmModal(app, title, message, cta, resolve).open();
	});
}

/** A choice between buttons. Resolves with the index of the one clicked, or null if cancelled. */
export function choose(app: App, title: string, message: string, buttons: string[]): Promise<number | null> {
	return new Promise((resolve) => {
		new ChoiceModal(app, title, message, buttons, resolve).open();
	});
}

class ChoiceModal extends Modal {
	private done = false;

	constructor(
		app: App,
		private title: string,
		private message: string,
		private buttons: string[],
		private resolve: (v: number | null) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(this.title);
		this.contentEl.createEl("p", { text: this.message });
		const row = new Setting(this.contentEl);
		this.buttons.forEach((text, i) =>
			row.addButton((b) => {
				b.setButtonText(text).onClick(() => {
					this.done = true;
					this.resolve(i);
					this.close();
				});
				if (i === 0) b.setCta();
			}),
		);
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.done) this.resolve(null);
	}
}

class PromptModal extends Modal {
	private value: string;
	private done = false;

	constructor(
		app: App,
		private title: string,
		initial: string,
		private cta: string,
		private resolve: (v: string | null) => void,
	) {
		super(app);
		this.value = initial;
	}

	onOpen(): void {
		this.setTitle(this.title);
		const submit = () => {
			const v = this.value.trim();
			if (!v) return;
			this.done = true;
			this.resolve(v);
			this.close();
		};
		new Setting(this.contentEl).addText((text) => {
			text.setValue(this.value).onChange((v) => (this.value = v));
			text.inputEl.addClass("mw-prompt-input");
			text.inputEl.addEventListener("keydown", (evt) => {
				if (evt.key === "Enter" && !evt.isComposing) {
					evt.preventDefault();
					submit();
				}
			});
			// Select the name without its extension, like Obsidian's rename.
			text.inputEl.win.setTimeout(() => {
				text.inputEl.focus();
				const dot = this.value.lastIndexOf(".");
				text.inputEl.setSelectionRange(0, dot > 0 ? dot : this.value.length);
			}, 0);
		});
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((b) => b.setButtonText(this.cta).setCta().onClick(submit));
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.done) this.resolve(null);
	}
}

class ConfirmModal extends Modal {
	private done = false;

	constructor(
		app: App,
		private title: string,
		private message: string,
		private cta: string,
		private resolve: (v: boolean) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(this.title);
		this.contentEl.createEl("p", { text: this.message });
		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((b) =>
				b
					.setButtonText(this.cta)
					.then((btn) => {
						// setDestructive() is Obsidian 1.13+; older versions use the same class as setWarning().
						if (requireApiVersion("1.13.0")) btn.setDestructive();
						else btn.buttonEl.addClass("mod-warning");
					})
					.onClick(() => {
						this.done = true;
						this.resolve(true);
						this.close();
					}),
			);
	}

	onClose(): void {
		this.contentEl.empty();
		if (!this.done) this.resolve(false);
	}
}

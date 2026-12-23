// Minimal Chrome DevTools Protocol client: run code in Obsidian's main window.

/** Connect to the main window of an Obsidian started with --remote-debugging-port. */
export async function connectMain(port) {
	const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
	for (const target of targets.filter((t) => t.type === "page" && t.webSocketDebuggerUrl)) {
		const session = await open(target.webSocketDebuggerUrl);
		// Pop-outs are pages too; the main window is the one that owns `app` and has no opener.
		// With a time limit: a window that is still loading may never answer.
		const isMain = await session.evaluate("typeof app !== 'undefined' && !window.opener", 5000).catch(() => false);
		if (isMain) return session;
		session.close();
	}
	return null;
}

async function open(url) {
	const ws = new WebSocket(url);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
		setTimeout(() => reject(new Error("no connection")), 5000);
	});
	let nextId = 0;
	const pending = new Map();
	ws.onmessage = (event) => {
		const msg = JSON.parse(event.data);
		const done = pending.get(msg.id);
		if (!done) return;
		pending.delete(msg.id);
		done(msg);
	};
	ws.onclose = () => {
		for (const done of pending.values()) done({ error: { message: "connection closed" } });
		pending.clear();
	};
	const send = (method, params) =>
		new Promise((resolve) => {
			const id = ++nextId;
			pending.set(id, resolve);
			ws.send(JSON.stringify({ id, method, params }));
		});
	return {
		/**
		 * Evaluate an expression (awaiting promises) and return its value, which
		 * must be JSON-serializable. With `ms`, give up after that long.
		 */
		async evaluate(expression, ms) {
			const sent = send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
			const msg = ms ? await Promise.race([sent, new Promise((r) => setTimeout(() => r({ error: { message: "no answer" } }), ms))]) : await sent;
			if (msg.error) throw new Error(msg.error.message);
			const { result, exceptionDetails } = msg.result;
			if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
			return result.value;
		},
		close() {
			ws.close();
		},
	};
}

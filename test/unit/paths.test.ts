import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { folderQuery, homeNoteFor, isSameOrInside, nameProblem, renameInLayout, templateFor } from "../../src/paths";

const mover = (oldPath: string, path: string) => (p: string) => (isSameOrInside(p, oldPath) ? path + p.slice(oldPath.length) : p);

describe("renameInLayout", () => {
	it("moves every file path inside a renamed folder, at any depth", () => {
		const layout = [
			{
				type: "split",
				children: [
					{ type: "tabs", children: [{ type: "leaf", state: { type: "markdown", state: { file: "School/CPSC 418/Lab 1.md" } } }] },
					{ type: "leaf", state: { type: "markdown", state: { file: "School2/Other.md" } } },
				],
			},
		];
		assert.equal(renameInLayout(layout, mover("School", "UBC")), true);
		const json = JSON.stringify(layout);
		assert.ok(json.includes('"UBC/CPSC 418/Lab 1.md"'));
		// A folder that only starts with the same letters is left alone.
		assert.ok(json.includes('"School2/Other.md"'));
	});

	it("moves a renamed file itself", () => {
		const layout = [{ type: "leaf", state: { state: { file: "Notes/A.md" } } }];
		assert.equal(renameInLayout(layout, mover("Notes/A.md", "Notes/B.md")), true);
		assert.equal(layout[0].state.state.file, "Notes/B.md");
	});

	it("reports no change when nothing points at the renamed item", () => {
		const layout = [{ type: "leaf", state: { state: { file: "Notes/A.md" } } }];
		assert.equal(renameInLayout(layout, mover("Other", "Else")), false);
		assert.equal(layout[0].state.state.file, "Notes/A.md");
	});
});

describe("nameProblem", () => {
	it("accepts ordinary names, dots inside included", () => {
		for (const name of ["Lecture 3.5", "Dr. Smith", "Notes", "a-b_c (1)"]) assert.equal(nameProblem(name), null, name);
	});

	it("rejects characters that some systems refuse, and slashes", () => {
		for (const name of ["a/b", "a\\b", "a:b", "a*b", "a?b", 'a"b', "a<b", "a>b", "a|b"]) assert.notEqual(nameProblem(name), null, name);
	});

	it("rejects a leading dot (hidden files Obsidian ignores)", () => {
		assert.notEqual(nameProblem(".hidden"), null);
	});
});

describe("templateFor", () => {
	const templates = { Physics: "T/physics.md", "Physics/Labs": "T/lab.md", Phys: "T/other.md" };
	it("uses the innermost folder with a template", () => {
		assert.equal(templateFor(templates, "Physics/Labs/Lab 1.md"), "T/lab.md");
		assert.equal(templateFor(templates, "Physics/Lecture 1.md"), "T/physics.md");
	});
	it("matches whole folder names only", () => {
		assert.equal(templateFor(templates, "Physical/Note.md"), null);
		assert.equal(templateFor(templates, "Phys/Note.md"), "T/other.md");
	});
	it("is null when no folder has one", () => {
		assert.equal(templateFor({}, "A/b.md"), null);
	});
});

describe("folderQuery", () => {
	it("matches the folder and its subfolders only, as a path regex", () => {
		assert.equal(folderQuery("Physics"), "path:/^Physics\\//");
		const re = new RegExp(folderQuery("Physics").slice("path:/".length, -1));
		assert.equal(re.test("Physics/Lecture 1.md"), true);
		assert.equal(re.test("Physics/Labs/Lab 1.md"), true);
		assert.equal(re.test("Physical/Note.md"), false);
		assert.equal(re.test("Notes/Physics/Note.md"), false);
	});
	it("escapes regex characters and slashes in folder names", () => {
		const re = new RegExp(folderQuery("Math (1+1)/Ch. 2").slice("path:/".length, -1));
		assert.equal(re.test("Math (1+1)/Ch. 2/Note.md"), true);
		assert.equal(re.test("Math 11/Ch. 2/Note.md"), false);
	});
});

describe("homeNoteFor", () => {
	const files = ["Physics/Lecture 1.md", "Physics/physics.md", "Physics/index.md", "Physics/Sub/Physics.md", "Chem/README.md", "Chem/Notes.md", "Bio/Sub/index.md", "Physics/Start.md"];
	it("uses the note chosen for the folder", () => {
		assert.equal(homeNoteFor("Physics", files, "Physics/Start.md"), "Physics/Start.md");
	});
	it("ignores a chosen note that is gone or outside the folder", () => {
		assert.equal(homeNoteFor("Physics", files, "Physics/Gone.md"), "Physics/physics.md");
		assert.equal(homeNoteFor("Physics", files, "Chem/Notes.md"), "Physics/physics.md");
	});
	it("then a note named like the folder, in any case, directly in it", () => {
		assert.equal(homeNoteFor("Physics/Sub", files, null), null, "named like its parent, not like Sub");
		assert.equal(homeNoteFor("Physics", files, null), "Physics/physics.md");
	});
	it("then its index or README note", () => {
		assert.equal(homeNoteFor("Chem", files, null), "Chem/README.md");
		assert.equal(homeNoteFor("Physics", files.filter((f) => f !== "Physics/physics.md"), null), "Physics/index.md");
	});
	it("not one in a subfolder, and none if there is none", () => {
		assert.equal(homeNoteFor("Bio", files, null), null);
	});
});

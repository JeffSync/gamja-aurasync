import { html } from "../lib/index.js";
import { keybindings } from "../keybindings.js";
import commands from "../commands.js";

function KeyBindingsHelp() {
	let l = keybindings.map((binding) => {
		let keys = [];
		if (binding.ctrlKey) {
			keys.push("Ctrl");
		}
		if (binding.altKey) {
			keys.push("Alt");
		}
		keys.push(binding.key);

		keys = keys.map((name, i) => {
			return html`
				${i > 0 ? "+" : null}
				<kbd>${name}</kbd>
			`;
		});

		return html`
			<dt>${keys}</dt>
			<dd>${binding.description}</dd>
		`;
	});

	l.push(html`
		<dt><kbd>Tab</kbd></dt>
		<dd>Compléter automatiquement un pseudo ou un salon</dd>
	`);

	if (!window.matchMedia("(pointer: none)").matches) {
		l.push(html`
			<dt><strong>Clic molette</strong></dt>
			<dd>Fermer la conversation</dd>
		`);
	}

	return html`<dl>${l}</dl>`;
}

function CommandsHelp() {
	let l = [...commands.keys()].map((name) => {
		let cmd = commands.get(name);

		let usage = [html`<strong>/${name}</strong>`];
		if (cmd.usage) {
			usage.push(" " + cmd.usage);
		}

		return html`
			<dt><code>${usage}</code></dt>
			<dd>${cmd.description}</dd>
		`;
	});

	return html`<dl>${l}</dl>`;
}

export default function Help() {
	return html`
		<h3>À propos</h3>
		<p>
			Le t'Chat d'AuraSync est construit sur <strong>gamja</strong>, un logiciel libre
			distribué sous licence <a href="https://www.gnu.org/licenses/agpl-3.0.fr.html" target="_blank" rel="noreferrer">AGPL v3</a>.
			Le code source de la version modifiée qui tourne ici est public : <a href="https://github.com/JeffSync/gamja-aurasync" target="_blank" rel="noreferrer">les sources du t'Chat</a>.
		</p>

		<h3>Raccourcis clavier</h3>
		<${KeyBindingsHelp}/>

		<h3>Commandes</h3>
		<${CommandsHelp}/>
	`;
}

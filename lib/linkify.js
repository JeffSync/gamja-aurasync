import { linkifyjs, html } from "./index.js";

linkifyjs.options.defaults.defaultProtocol = "https";

linkifyjs.registerCustomProtocol("irc");
linkifyjs.registerCustomProtocol("ircs");
linkifyjs.registerCustomProtocol("geo", true);

const IRCChannelToken = linkifyjs.createTokenClass("ircChannel", {
	isLink: true,
	toHref() {
		return "irc:///" + this.v;
	},
});

linkifyjs.registerPlugin("ircChannel", ({ scanner, parser }) => {
	const { POUND, UNDERSCORE, DOT, HYPHEN } = scanner.tokens;
	const { alphanumeric } = scanner.tokens.groups;

	const Prefix = parser.start.tt(POUND);
	const Channel = new linkifyjs.State(IRCChannelToken);
	const Divider = Channel.tt(DOT);

	Prefix.ta(alphanumeric, Channel);
	Prefix.tt(POUND, Channel);
	Prefix.tt(UNDERSCORE, Channel);
	Prefix.tt(DOT, Divider);
	Prefix.tt(HYPHEN, Channel);
	Channel.ta(alphanumeric, Channel);
	Channel.tt(POUND, Channel);
	Channel.tt(UNDERSCORE, Channel);
	Channel.tt(HYPHEN, Channel);
	Divider.ta(alphanumeric, Channel);
});

/*
 * Lot 7 de l'audit (06 C6), test/liens.test.js :
 * - seuls ces schémas font un lien ; file: ne le fait jamais ;
 * - irc: et ircs: seulement sans hôte (irc:///#salon, un salon du t'Chat) :
 *   irc://hote-tiers/#salon ouvrait au clic le client du système sur un
 *   serveur tiers ;
 * - les caractères qui forcent la direction (U+202A à U+202E, U+2066 à
 *   U+2069) ne débordent pas : un texte qui en porte est isolé dans un
 *   <bdi>, et le texte affiché d'un lien en est retiré (« …/[U+202E]exe.gnp »
 *   s'affichait « …/png.exe »).
 */
const SCHEMAS = new Set(["http:", "https:", "mailto:", "geo:"]);
const FORCAGE = /[\u202A-\u202E\u2066-\u2069]/;
const FORCAGES = /[\u202A-\u202E\u2066-\u2069]/g;

function lienAdmis(href) {
	let m = /^([a-z][a-z0-9+.-]*):/i.exec(href);
	if (!m) {
		return false;
	}
	let schema = m[1].toLowerCase() + ":";
	if (SCHEMAS.has(schema)) {
		return true;
	}
	if (schema === "irc:" || schema === "ircs:") {
		return /^ircs?:\/\/\//i.test(href);
	}
	return false;
}

/* Les espaces autour restent hors du <bdi> : dedans, l'espace final passait
 * du côté gauche et collait le texte au lien qui suit. */
function texte(s) {
	if (!FORCAGE.test(s)) {
		return s;
	}
	let [, avant, milieu, apres] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
	return [avant, html`<bdi>${milieu}</bdi>`, apres];
}

export default function linkify(text, onClick) {
	let links = linkifyjs.find(text);

	let children = [];
	let last = 0;
	links.forEach((match) => {
		if (!match.isLink || !lienAdmis(match.href)) {
			return;
		}

		const prefix = text.substring(last, match.start);
		children.push(texte(prefix));

		children.push(html`
			<a
				href=${match.href}
				target="_blank"
				rel="noreferrer noopener"
				onClick=${onClick}
			>${match.value.replace(FORCAGES, "")}</a>
		`);

		last = match.end;
	});

	const suffix = text.substring(last);
	children.push(texte(suffix));

	return children;
}

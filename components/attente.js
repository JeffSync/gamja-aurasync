/*
 * Avant la premiere connexion au t'Chat : config.json en route, puis /socket.
 * Meme carte que les ecrans plein cadre (components/ecran.js), sans bouton ni
 * focus : rien n'est fini. Elle ne parait qu'au bout d'une seconde, pour ne pas
 * clignoter a chaque ouverture ; ou aussitot si quelque chose est en panne, avec
 * la banniere d'App.
 */

import { html, Component } from "../lib/index.js";

export const DELAI_AFFICHAGE = 1000;

export default class Attente extends Component {
	state = { longue: false };

	componentDidMount() {
		this.minuterie = setTimeout(() => this.setState({ longue: true }), DELAI_AFFICHAGE);
	}

	componentWillUnmount() {
		clearTimeout(this.minuterie);
	}

	render() {
		let carte = null;
		if (this.state.longue || this.props.panne) {
			carte = html`
				<div class="ecran">
					<div class="ecran-logo ecran-logo-attente" role="img" aria-label="t'Chat AuraSync"></div>
					<h1>Connexion au t'Chat…</h1>
					<a class="ecran-lien" href="/">Revenir à AuraSync</a>
				</div>
			`;
		}
		// aria-live : la carte est lue quand elle parait
		return html`<main id="connect" aria-live="polite">${carte}</main>`;
	}
}

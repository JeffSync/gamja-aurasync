/*
 * Avant la premiere connexion au t'Chat : config.json en route, puis /socket.
 * Meme carte que les ecrans plein cadre (components/ecran.js), sans focus : rien
 * n'est fini. Elle ne parait qu'au bout d'une seconde, pour ne pas clignoter a
 * chaque ouverture ; ou aussitot si quelque chose est en panne.
 *
 * props : panne, la phrase a dire, ou null ; onReessayer. Les essais
 * automatiques continuent ; « Réessayer » avance seulement le suivant.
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
		let { panne, onReessayer } = this.props;
		let carte = null;
		if (this.state.longue || panne) {
			carte = html`
				<div class="ecran">
					<div class="ecran-logo ecran-logo-attente" role="img" aria-label="t'Chat AuraSync"></div>
					<h1>Connexion au t'Chat…</h1>
					${panne && html`<p role="alert">${panne}</p>`}
					${panne && html`<button type="button" class="ecran-bouton" onClick=${onReessayer}>Réessayer</button>`}
					<a class="ecran-lien" href="/">Revenir à AuraSync</a>
				</div>
			`;
		}
		// aria-live : la carte est lue quand elle parait
		return html`<main id="connect" aria-live="polite">${carte}</main>`;
	}
}

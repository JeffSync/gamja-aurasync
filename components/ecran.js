/*
 * Ecran plein cadre du t'Chat, quand il n'y a plus de conversation a montrer :
 * fin de connexion, compte suspendu, aucun identifiant. Une seule mise en page
 * (aurasync-theme.css, « Ecrans plein cadre ») ; la page sans JavaScript
 * d'index.html en reprend les classes.
 *
 * props : une fin de lib/connexion.js, { titre, message, bouton, adresse }.
 * bouton null : le compte est suspendu, seul reste le retour au site (D-067).
 */

import { html, Component, createRef } from "../lib/index.js";

export default class Ecran extends Component {
	carte = createRef();

	// L'ecran remplace tout le t'Chat : le focus vient sur la carte, dont un
	// lecteur d'ecran lit alors le titre et le message. Pas sur le bouton : une
	// frappe en cours dans la saisie l'activerait.
	componentDidMount() {
		this.carte.current.focus();
	}

	render() {
		let { titre, message, bouton, adresse } = this.props;

		let action = null;
		if (adresse) {
			action = html`<a class="ecran-bouton" href=${adresse}>${bouton}</a>`;
		} else if (bouton) {
			action = html`<button type="button" class="ecran-bouton" onClick=${() => window.location.reload()}>${bouton}</button>`;
		}

		return html`
			<main id="connect">
				<div
					class="ecran"
					ref=${this.carte}
					tabindex="-1"
					role="alertdialog"
					aria-labelledby="ecran-titre"
					aria-describedby="ecran-message"
				>
					<div class="ecran-logo" role="img" aria-label="t'Chat AuraSync"></div>
					<h1 id="ecran-titre">${titre}</h1>
					<p id="ecran-message">${message}</p>
					${action}
					<a class=${action ? "ecran-lien" : "ecran-bouton"} href="/">Revenir à AuraSync</a>
				</div>
			</main>
		`;
	}
}

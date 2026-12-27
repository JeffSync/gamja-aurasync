/*
 * Traduction des textes renvoyes par le serveur (D-056).
 *
 * UnrealIRCd et Anope repondent en anglais. Rien de ce qu'ils disent ne
 * s'affiche tel quel : chaque texte passe par une table, par code numerique
 * et, quand la raison porte le sens (531, 404, 972, fins de connexion,
 * raisons de KICK), par motif ancre au debut du texte. Vocabulaire AuraSync :
 * « salon », « t'Chat », jamais « channel » ni « IRC » (D-001).
 *
 * Repli : un texte inconnu devient une phrase francaise generique ; le code
 * et le texte d'origine partent dans console.error. L'erreur n'est pas
 * avalee, l'anglais n'atteint jamais l'ecran.
 *
 * On traduit a l'affichage, jamais dans msg.params (D-021) : le client
 * compare ces valeurs ailleurs.
 *
 * Les motifs reposent sur les textes d'UnrealIRCd 6.2.7 et d'Anope 2.0.20 :
 * ils se relisent a chaque montee de version.
 *
 * Module pur, sans import : teste par test/irc-errors.test.js.
 */

export const REPLI_ERREUR = "Le t'Chat a refusé cette action.";
export const REPLI_FIN = "Tu as été déconnecté(e) du t'Chat.";
/* Une sanction sans motif (D-058) : jamais un texte vide ni anglais. */
export const MOTIF_NON_PRECISE = "motif non précisé";
export const CONNEXION_PERDUE = "Connexion perdue, reconnexion…";
/* Pas encore connecte(e) : config.json ou /socket en panne, on reessaie. */
export const SANS_REPONSE = "Le t'Chat ne répond pas, nouvel essai…";
/* Le serveur ne propose plus « sasl » : Anope arrete, ou plus relie. */
export const SANS_IDENTIFICATION = "Le t'Chat ne peut pas t'identifier pour le moment. Nouvel essai automatique…";
/* Un geste pendant une coupure (client.send) : rien n'est parti. */
export const ENVOI_IMPOSSIBLE = "Impossible pour l'instant : connexion perdue, reconnexion…";
export const REPLI_INTERNE = "Une erreur est survenue dans le t'Chat. Recharge la page.";

/*
 * Pseudos des services et des bots BotServ, pour reconnaitre un KICK ou un
 * kill automatique. AuraBot est le seul bot assigne aux salons.
 *
 * Les services prennent des noms AuraSync (D-061) : les deux jeux de noms
 * sont reconnus, avant et apres la bascule d'Anope. Les anciens restent
 * interdits a tout membre (ban nick, FORBID) : les garder est sans risque.
 */
const SERVICES = [
	"ChanServ", "NickServ", "OperServ", "BotServ", "MemoServ", "HostServ",
	"SalonSync", "PseudoSync", "OperSync", "BotSync", "MemoSync", "HostSync",
	"Global", "AuraBot",
];
/* OperServ KICK signe « Jeff (motif) », sous l'un ou l'autre nom. */
const OPERSERV = ["OperServ", "OperSync"];

const MESSAGES = {
	/* Salons */
	"403": "Ce salon n'existe pas. Retrouve la liste complète dans le panneau Salons.",
	"404": "Tu ne peux pas écrire dans ce salon.",
	"405": "Tu as atteint le nombre maximum de salons ouverts. Quitte un salon avant d'en rejoindre un autre.",
	"448": "Tu ne peux pas rejoindre ce salon.",
	"470": "Ce salon est complet.",
	"471": "Ce salon est complet.",
	"473": "Ce salon est sur invitation.",
	"474": "Tu ne peux pas rejoindre ce salon car tu es banni(e).",
	"475": "Ce salon demande une clé d'accès.",
	"476": "Ce nom de salon n'est pas valide.",
	"477": "Ce salon demande d'être identifié(e).",
	"478": "La liste des bannissements de ce salon est pleine.",
	"482": "Tu n'as pas les droits nécessaires sur ce salon.",
	"489": "Ce salon demande une connexion sécurisée.",
	"499": "Seul le responsable du salon peut faire ça.",
	"500": "Trop de salons rejoints d'un coup. Patiente un instant et réessaie.",
	/* 520 : salon reserve aux operateurs. Le flou est voulu (D-056) : on ne
	 * revele pas l'existence d'un salon d'equipe. */
	"520": "Ce salon est sur invitation.",

	/* Membres et messages */
	"401": "Pseudo inconnu : personne ne porte ce pseudo.",
	"406": "Pseudo inconnu : personne ne porte ce pseudo.",
	"407": "Trop de destinataires pour un seul message.",
	"411": "Ton message n'a pas de destinataire.",
	"412": "Ton message est vide.",
	"417": "Ton message est trop long.",
	"439": "Tu ouvres trop de conversations à la fois. Patiente quelques secondes.",
	"441": "Cette personne n'est pas dans le salon.",
	"442": "Tu n'es pas dans ce salon.",
	"443": "Cette personne est déjà dans le salon.",
	"531": "Cette personne ne peut pas recevoir ton message.",

	/* Pseudo */
	"431": "Aucun pseudo indiqué.",
	"432": "Ce pseudo n'est pas valide.",
	"433": "Ce pseudo est déjà utilisé.",
	"436": "Ce pseudo est en conflit avec une autre connexion.",
	"437": "Ce pseudo est momentanément indisponible.",
	"447": "Tu ne peux pas changer de pseudo dans ce salon.",

	/* Commandes et connexion */
	"421": "Cette commande n'existe pas sur le t'Chat.",
	"451": "Action impossible dans l'état actuel de la connexion.",
	"461": "Il manque un paramètre à cette commande.",
	"462": "Action impossible dans l'état actuel de la connexion.",
	"464": "Mot de passe incorrect.",
	"465": "Ton accès au t'Chat est refusé.",
	"481": "Tu n'as pas les droits nécessaires.",
	"491": "Accès refusé.",

	/* Identification automatique (SASL) */
	"902": "Le t'Chat n'a pas pu t'identifier. Réessaie dans un instant.",
	"904": "Le t'Chat n'a pas pu t'identifier. Réessaie dans un instant.",
	"905": "Le t'Chat n'a pas pu t'identifier. Réessaie dans un instant.",
	"906": "Le t'Chat n'a pas pu t'identifier. Réessaie dans un instant.",
	"907": "Le t'Chat n'a pas pu t'identifier. Réessaie dans un instant.",

	/* Refus au-dela de 568, que irc.isError ne connait pas */
	"696": "Ce réglage du salon n'est pas valide.",
	"972": "Tu ne peux pas faire ça.",
	"974": "Tu ne peux pas modifier ce réglage du salon.",

	/* Reglages du salon (D-068) */
	/* « Halfops cannot set mode X » (api-channelmode.c:666) */
	"460": "Ce réglage est réservé aux opérateurs du salon.",
	/* « X :is unknown mode char to me » */
	"472": "Ce réglage n'existe pas sur le t'Chat.",
	/* MLOCK de SalonSync (mode.c:994-1003) : affiche dans le salon */
	"742": "Ce réglage est fixé par l'équipe du réseau.",
};

/*
 * Motifs par code : [expression ancree au debut, traduction]. La traduction
 * est une chaine, ou une fonction qui recoit les captures. Le premier motif
 * qui correspond l'emporte : les plus precis d'abord.
 */
const MOTIFS = {
	"448": [
		/* La porte des salons, au serveur (deploy/unrealircd/salons.conf du depot
		 * aurasync) : la raison est la notre, on la montre nue. */
		[/^Cannot join channel: (Ce salon .+)$/, (m) => m[1]],
		[/^Cannot join channel: Channel name /, "Ce nom de salon n'est pas valide."],
	],
	"531": [
		/* Notre spamfilter (D-054) : la raison est la notre, on la montre nue. */
		[/^Message blocked: (.+)$/, (m) => m[1]],
		[/^DCC blocked/, "Ce fichier ne peut pas être envoyé."],
		[/^User does not accept private messages containing swearing/, "Cette personne refuse les messages privés contenant des grossièretés."],
		[/^User does not accept private messages/, "Cette personne n'accepte pas les messages privés."],
		[/^User does not accept CTCPs/, "Cette personne n'accepte pas ce type de message."],
		[/^You must identify to a registered nick/, "Cette personne n'accepte que les messages des comptes identifiés."],
		[/^You must be connected via TLS/, "Cette personne n'accepte que les connexions sécurisées."],
		[/^Recipient is not connected via TLS/, "Cette personne n'a pas de connexion sécurisée : ton message ne lui a pas été envoyé."],
	],
	"404": [
		[/^Message blocked due to a text ban/, "Ce message contient un texte interdit dans ce salon."],
		[/^Message blocked: (.+)$/, (m) => m[1]],
		/* Ban et ~quiet (D-059) donnent le meme texte : message.c, defaut de
		   can_send_to_channel, quiet.c ne pose pas d'errmsg. */
		[/^You are banned/, "Tu ne peux plus écrire dans ce salon."],
		[/^You need voice/, "Ce salon est modéré : seules les personnes autorisées peuvent y écrire."],
		[/^You must have a registered nick/, "Seuls les comptes identifiés peuvent écrire dans ce salon."],
		[/^No external channel messages/, "Rejoins le salon pour y écrire."],
		[/^Color is not permitted/, "Les couleurs ne sont pas autorisées dans ce salon."],
		[/^Control codes/, "La mise en forme (gras, couleurs…) n'est pas autorisée dans ce salon."],
		[/^CTCPs are not permitted/, "Ce type de message n'est pas autorisé dans ce salon."],
		[/^NOTICEs are not permitted/, "Ce type de message n'est pas autorisé dans ce salon."],
		[/^Swearing is not permitted/, "Les grossièretés ne sont pas autorisées dans ce salon."],
		[/^Flooding \(Your last message is too similar/, "Message non envoyé : il ressemble trop aux précédents."],
		[/^Flooding/, "Message non envoyé : tu écris trop vite. Patiente un instant."],
		[/^Channel is being flooded/, "Le salon est saturé, ton message n'a pas été transmis. Réessaie dans un instant."],
	],
	"972": [
		[/^\S+ is a channel (owner|admin|operator)/, "Tu ne peux pas expulser un opérateur du salon."],
		[/^\S+ is a halfop/, "Tu ne peux pas expulser un modérateur du salon."],
		[/^\S+ is a Service Bot/, "Tu ne peux pas expulser un service du t'Chat."],
		[/^You cannot change the topic on \S+ while being banned/, "Tu ne peux pas changer le sujet d'un salon dont tu es banni(e)."],
		[/^Voice \(\+v\) or higher is required in order to change the topic/, "Ce salon est modéré : tu ne peux pas en changer le sujet."],
		[/^Command blocked: (.+)$/, (m) => m[1]],
		[/^Message rejected, your \S+ client MUST use UTF-8/, "Message refusé : il contient des caractères non pris en charge."],
	],
	"974": [
		[/^You are not an IRC operator/, "Ce réglage est réservé à l'équipe du t'Chat."],
		[/^\+i must be set/, "Ce réglage demande que le salon soit sur invitation."],
	],
	"696": [
		[/^Channel key contains forbidden characters/, "La clé du salon contient des caractères interdits, ou elle est trop longue."],
		[/^Channel limit \(\+l\) needs to be a positive number/, "La limite du salon doit être un nombre positif."],
	],
};

/* Raisons des kills automatiques des services (Anope 2.0.20). */
const KILLS_SERVICES = [
	[/^Services nickname-enforcer kill/, "Tu as été déconnecté(e) : ce pseudo appartient à un autre compte."],
	[/^Q-Lined/, "Tu as été déconnecté(e) : ce pseudo est réservé."],
	[/^(Defcon )?[Ss]ession limit exceeded/, "Trop de connexions simultanées depuis ton adresse."],
	[/^Too many invalid passwords/, "Trop de tentatives d'identification."],
];

export const DECONNEXION_SECURITE = "Tu as été déconnecté(e) du t'Chat pour ta sécurité. Patiente une minute avant de te reconnecter.";

/* Fins de connexion : motifs sur la raison, une fois « Closing Link » retire. */
const FINS = [
	[/^Killed (?:by (\S+) )?\((.*)\)$/, (m) => finKill(m[1], m[2])],
	[/^You are not welcome on this/, "Ton accès au t'Chat est refusé."],
	/* GLINE ~account: pose par le site a la suspension d'un compte (D-075) :
	 * deux motifs fixes, poses par l'API, traduits en phrase entiere. Memes
	 * phrases que lib/suspension.js (texte A du 12 novembre), sans import :
	 * test/suspension.test.js verifie qu'elles restent identiques. */
	[/^Banned \(G-Lined\): Compte suspendu(?: \[ID: [^\]]*\])?$/, "Ton compte est suspendu. Tu ne peux pas accéder au t'Chat pour le moment."],
	[/^Banned \(G-Lined\): Compte banni(?: \[ID: [^\]]*\])?$/, "Ton compte est banni. Tu ne peux plus accéder au t'Chat."],
	/* KLINE ~account: de 60 s pose par le site a un geste de securite
	 * (D-081 § 2, lot 2b) : mot de passe change ou reinitialise, « deconnecter
	 * tous mes appareils », compte supprime. Motif fixe de l'API
	 * (services/tchat-securite.ts). Ce n'est pas une suspension. */
	[/^Banned \(K-Lined\): Deconnexion de securite(?: \[ID: [^\]]*\])?$/, DECONNEXION_SECURITE],
	/* banned_client (quit.c) : « Banned (G-Lined): motif [ID: …] », motif
	 * masque s'il contient l'adresse du membre. Un AKILL d'Anope arrive en
	 * G-Line, motif « [Jeff] motif (ID: …) ». */
	[/^Banned \((?:[GKZ]-Lined|realname)\)(?:: (.*?))?(?: \[ID: [^\]]*\])?$/, (m) => "Ton accès au t'Chat est suspendu : " + motifBan(m[1])],
	[/^[GKZ]-?Lined/, "Ton accès au t'Chat est refusé."],
	/* authprompt : identification exigee et absente. */
	[/^Account required to connect/, "Le t'Chat n'a pas pu t'identifier : ta session sur AuraSync a peut-être expiré."],
	[/^Ping timeout/, CONNEXION_PERDUE],
	[/^(Excess Flood|Max SendQ exceeded)/, "Tu as été déconnecté(e) : trop de messages envoyés d'un coup."],
	[/^(Throttled|Too many connections|Too many unknown connections)/, "Trop de connexions depuis ton adresse. Patiente une minute avant de revenir."],
	[/^Registration Timeout/, "La connexion au t'Chat n'a pas abouti. Recharge la page."],
];

/*
 * Motifs des trois kickers d'AuraBot qui menent au ban automatique (D-062) :
 * lib/sanction-auto.js les reconnait. Le filet d'UnrealIRCd (floodprot) dit
 * la meme chose, mais n'est pas un kicker d'AuraBot.
 */
export const MOTIF_FLOOD = "trop de messages en peu de temps";
export const MOTIF_REPETITION = "messages répétés";
export const MOTIF_MAJUSCULES = "trop de majuscules";

/*
 * Raisons de KICK posees par le serveur ou par Anope 2.0.20 (relevees dans
 * les sources : cs_kick, cs_ban, cs_akick, cs_set, cs_enforce, cs_suspend,
 * os_forbid, bs_kick, src/channels.cpp). Une traduction vide : rien a dire.
 *
 * Anope traduit ses raisons dans la langue du compte expulse, le francais
 * chez nous (D-062, 31 octobre) : chaque raison existe en anglais et dans
 * la version de language/anope.fr_FR.po. Apostrophe droite ou courbe, et
 * espace insecable devant « ! », sont acceptees.
 */
const KICKS = [
	/* UnrealIRCd, floodprot. */
	[/^Flooding \(Your last message is too similar/, MOTIF_REPETITION],
	[/^Flooding/, MOTIF_FLOOD],
	/* ChanServ : RESTRICTED, AKICK, raison par defaut de KICK et BAN. */
	[/^You are not permitted to be on this channel/, "salon réservé"],
	[/^User has been banned from the channel/, "banni(e) du salon"],
	[/^Requested$/, ""],
	[/^This channel has been suspended\.$/, "salon suspendu"],
	[/^This channel may not be used\.$/, "salon suspendu"],
	[/^This channel has been forbidden: /, "salon interdit"],
	[/^Vous n['’]êtes pas autorisé à être sur ce canal\.$/, "salon réservé"],
	[/^L['’]utilisateur a été banni du canal\.?$/, "banni(e) du salon"],
	[/^Ce canal a été suspendu\.$/, "salon suspendu"],
	[/^Ce canal ne peut pas être utilisé\.$/, "salon suspendu"],
	[/^Ce canal a été interdit[\s\u00a0]?: /, "salon interdit"],
	/* BotServ, kickers automatiques. */
	[/^Don't use bolds on this channel!$/, "pas de gras dans ce salon"],
	[/^Don't use colors on this channel!$/, "pas de couleurs dans ce salon"],
	[/^Don't use reverses on this channel!$/, "pas de texte inversé dans ce salon"],
	[/^Don't use italics on this channel!$/, "pas d'italique dans ce salon"],
	[/^Don't use underlines on this channel!$/, "pas de soulignement dans ce salon"],
	[/^Turn caps lock OFF!$/, MOTIF_MAJUSCULES],
	[/^Watch your language!$/, "langage inapproprié"],
	[/^Don't use the word ".*" on this channel!$/, "mot interdit dans ce salon"],
	[/^Stop flooding!$/, MOTIF_FLOOD],
	[/^Stop repeating yourself!$/, MOTIF_REPETITION],
	[/^Don't use AMSGs!$/, "même message envoyé dans plusieurs salons"],
	/* Les memes, en francais d'Anope. */
	[/^N['’]utilisez pas de caractères gras sur ce canal[\s\u00a0]?!$/, "pas de gras dans ce salon"],
	[/^N['’]utilisez pas de couleurs sur ce canal[\s\u00a0]?!$/, "pas de couleurs dans ce salon"],
	[/^N['’]utilisez pas de caractères inversés sur ce canal[\s\u00a0]?!$/, "pas de texte inversé dans ce salon"],
	[/^N['’]utilisez pas d['’]italique sur le canal[\s\u00a0]?!$/, "pas d'italique dans ce salon"],
	[/^N['’]utilisez pas de caractères soulignés sur ce canal[\s\u00a0]?!$/, "pas de soulignement dans ce salon"],
	[/^Cessez d['’]utiliser tant de majuscules[\s\u00a0]?!$/, MOTIF_MAJUSCULES],
	[/^Surveillez votre langage[\s\u00a0]?!$/, "langage inapproprié"],
	[/^Ne dites pas .* sur ce canal[\s\u00a0]?!$/, "mot interdit dans ce salon"],
	[/^Arrêtez d['’]envoyer autant de messages[\s\u00a0]?!$/, MOTIF_FLOOD],
	[/^Arrêtez de vous répéter[\s\u00a0]?!$/, MOTIF_REPETITION],
	[/^N['’]utilisez pas de AMSG[\s\u00a0]?!$/, "même message envoyé dans plusieurs salons"],
];

/*
 * ChanServ ENFORCE : « RESTRICTED enforced by Jeff », en francais
 * « RESTRICTED appliqué par Jeff » ou « Bans appliqués par Jeff ». Le vrai
 * auteur est le pseudo final.
 */
const ENFORCES = {
	RESTRICTED: "salon réservé",
	REGONLY: "salon réservé aux comptes identifiés",
	SSLONLY: "salon réservé aux connexions sécurisées",
	BANS: "banni(e) du salon",
	LIMIT: "salon complet",
};

function chercher(motifs, texte) {
	for (let [motif, traduction] of motifs) {
		let m = motif.exec(texte);
		if (m) {
			return typeof traduction === "function" ? traduction(m) : traduction;
		}
	}
	return null;
}

function signaler(code, texte) {
	console.error("t'Chat : texte serveur non traduit", code, texte);
}

/* Derniere barriere : jamais « IRC » a l'ecran, d'ou que vienne le texte. */
function propre(texte, repli, code, origine) {
	if (/IRC/i.test(texte)) {
		signaler(code, origine);
		return repli;
	}
	return texte;
}

/* Motif d'un ban reseau, sans l'auteur ni l'identifiant qu'Anope ajoute. */
function motifBan(motif) {
	motif = (motif || "").replace(/^\[[^\]]*\] /, "").replace(/ \(ID: [^)]*\)$/, "").trim();
	return motif || MOTIF_NON_PRECISE;
}

function finKill(auteur, raison) {
	let connue = chercher(KILLS_SERVICES, raison);
	if (connue !== null) {
		return connue;
	}
	let parService = !auteur || SERVICES.includes(auteur);
	if (parService || !raison) {
		/* Raison automatique inconnue, ou absente : on ne l'affiche pas. */
		if (raison) {
			signaler("KILL", raison);
		}
		return "Tu as été déconnecté(e) par l'équipe : " + MOTIF_NON_PRECISE;
	}
	/* Raison ecrite par un membre de l'equipe. */
	return "Tu as été déconnecté(e) par l'équipe : " + raison;
}

/*
 * Traduit une erreur numerique. `command` est le code (« 473 », « FAIL »),
 * `texte` le dernier parametre du message serveur.
 */
export function translateError(command, texte) {
	texte = texte || "";
	let motifs = MOTIFS[command];
	if (motifs) {
		let trouve = chercher(motifs, texte);
		if (trouve !== null) {
			return propre(trouve, MESSAGES[command] || REPLI_ERREUR, command, texte);
		}
	}
	if (MESSAGES[command]) {
		if (motifs) {
			/* Code connu, raison inconnue : on garde la trace du detail perdu. */
			signaler(command, texte);
		}
		return MESSAGES[command];
	}
	signaler(command, texte);
	return REPLI_ERREUR;
}

/* Traduit le texte d'un ERROR (fin de connexion imposee par le serveur). */
/* Raison d'un ERROR, sans « Closing Link: <client> (…) ». */
export function raisonFin(texte) {
	texte = texte || "";
	let m = /^Closing Link: \S+ \((.*)\)$/.exec(texte);
	return m ? m[1] : texte;
}

export function translateClosing(texte) {
	texte = texte || "";
	let raison = raisonFin(texte);
	let trouve = chercher(FINS, raison);
	if (trouve !== null) {
		return propre(trouve, REPLI_FIN, "ERROR", texte);
	}
	signaler("ERROR", texte);
	return REPLI_FIN;
}

/*
 * Analyse un KICK : vrai auteur et raison traduite (D-056). `auteur` est le
 * pseudo (ou le serveur) qui expulse, `raison` le texte recu. Renvoie
 * { auteur, raison } ; raison vaut "" quand aucun motif n'est arrive.
 *
 * Quand un service ou AuraBot expulse pour un membre de l'equipe, Anope
 * signe la raison (SIGNKICK, signkickformat « %m (%n) ») : « Requested
 * (Jeff) » pour un !kb sans motif. L'auteur affiche est alors Jeff. OperServ
 * KICK ecrit « Jeff (motif) ». Une expulsion par masque ajoute
 * « (Matches *!*@hote) », retire.
 */
function analyseBrute(raison, auteur) {
	raison = (raison || "").trim();
	auteur = auteur || "";
	if (!raison || raison === auteur) {
		return { auteur, raison: "" };
	}
	if (!SERVICES.includes(auteur)) {
		/* Le serveur (floodprot) ou un membre de l'equipe en direct. */
		let trouve = chercher(KICKS, raison);
		if (trouve !== null) {
			return { auteur, raison: trouve };
		}
		if (auteur.includes(".")) {
			signaler("KICK", raison);
			return { auteur, raison: "" };
		}
		return { auteur, raison: propre(raison, "", "KICK", raison) };
	}

	let origine = raison;
	let signe = null;
	let m;
	if (OPERSERV.includes(auteur) && (m = /^(\S+) \((.*)\)$/.exec(raison))) {
		[, signe, raison] = m;
	} else if ((m = /^(.*) \(([^()\s]+)\)$/.exec(raison))) {
		[, raison, signe] = m;
	} else if ((m = /^(\S+) (?:enforced by|appliqu(?:é|ée|és) par) (\S+)$/.exec(raison)) && ENFORCES[m[1].toUpperCase()]) {
		return { auteur: m[2], raison: ENFORCES[m[1].toUpperCase()] };
	}
	raison = raison.replace(/ \(Matches [^)]*\)$/, "").trim();

	let trouve = raison ? chercher(KICKS, raison) : "";
	if (trouve !== null) {
		return { auteur: signe || auteur, raison: trouve };
	}
	if (signe) {
		/* Motif ecrit par le membre de l'equipe qui a signe. */
		return { auteur: signe, raison: propre(raison, "", "KICK", origine) };
	}
	/* Texte anglais d'un service que la table ignore. */
	signaler("KICK", origine);
	return { auteur, raison: "" };
}

/*
 * D-058 : le membre voit toujours un motif. Sans motif (« Requested »
 * d'Anope, KICK sans raison, texte automatique inconnu) : « motif non
 * précisé ».
 */
export function analyseKick(raison, auteur) {
	let kick = analyseBrute(raison, auteur);
	return { auteur: kick.auteur, raison: kick.raison || MOTIF_NON_PRECISE };
}

/* Raison seule, pour l'afficher entre parentheses. */
export function translateKickReason(raison, auteur) {
	return analyseKick(raison, auteur).raison;
}

/*
 * Erreur remontee par le client (evenement « error ») : une IRCError porte
 * le message d'origine dans `msg`. Les autres erreurs viennent du client
 * lui-meme et sont deja en francais (« Erreur de connexion »…).
 */
export function translateClientError(err) {
	if (err && err.msg && typeof err.msg.command === "string") {
		let msg = err.msg;
		let texte = msg.params && msg.params.length > 0 ? msg.params[msg.params.length - 1] : "";
		if (msg.command === "ERROR") {
			return translateClosing(texte);
		}
		return translateError(msg.command, texte);
	}
	return err;
}

/*
 * Point d'entree unique de tout texte affiche en banniere : App.showError
 * l'appelle lui-meme, pour qu'aucun appelant ne puisse l'oublier.
 *
 * - IRCError, ou erreur dont une cause est une IRCError (join, whois,
 *   roundtrip, evenement « error ») : traduite par la table (D-056) ;
 * - erreur native du navigateur (TypeError, DOMException…) : son texte est
 *   anglais, repli generique ;
 * - Error du client ou chaine : nos textes, deja francais. Les causes ne
 *   sont pas affichees (elles partent dans la console avec l'erreur).
 *
 * La barriere ne vise que le mot « IRC » en debut de mot : un pseudo
 * comme « Mirco » passe, « irc.aurasync.fr » non (D-001).
 */
export function displayError(err) {
	for (let e = err; e; e = e.cause) {
		if (e.msg && typeof e.msg.command === "string") {
			return translateClientError(e);
		}
	}
	let texte;
	if (err instanceof Error) {
		if (err.name !== "Error") {
			signaler(err.name, err.message);
			return REPLI_INTERNE;
		}
		texte = err.message;
	} else {
		texte = err === null || err === undefined ? "" : String(err);
	}
	if (!texte) {
		return REPLI_INTERNE;
	}
	if (/(^|[^a-z])irc/i.test(texte)) {
		signaler("banniere", texte);
		return REPLI_INTERNE;
	}
	return texte;
}

/*
 * Anti-flood d'UnrealIRCd 6.2.7 (floodprot.c), mission 2 de l'etape 3 :
 * l'avis aux % et @ du salon, et le +m / -m pose puis retire par le serveur.
 *
 * DUREE_MODERATION_AUTO suit le profil `aurasync` par defaut
 * (unrealircd.conf, set::anti-flood::channel, « 60m#m2 ») : plus de 60
 * messages en 15 secondes, +m pendant 2 minutes. Ni l'avis ni le MODE ne
 * portent la duree : si le profil change, cette constante et
 * PROFIL_MODERATION changent avec lui.
 */
export const DUREE_MODERATION_AUTO = "2 minutes";
const PROFIL_MODERATION = { limite: 60, secondes: 15 };

export const MODERATION_POSEE = "Le t'Chat a ralenti le salon pendant " + DUREE_MODERATION_AUTO + " : trop de messages en même temps.";
export const MODERATION_LEVEE = "Le t'Chat a rouvert le salon à tout le monde.";
export const REPLI_AVIS = "Le t'Chat a signalé une activité inhabituelle dans ce salon.";

/* Types de floodprot (floodtypes[], floodprot.c:67-76), au pluriel. */
const TYPES_FLOOD = {
	"msg/noticeflood": "messages",
	"CTCPflood": "commandes CTCP",
	"nickflood": "changements de pseudo",
	"knockflood": "demandes d'invitation",
	"joinflood": "arrivées",
	"pasteflood": "collages",
	"repeating": "messages répétés",
};

/* Ce que le mode pose change pour le salon. Sans entree : rien de plus. */
const MODES_FLOOD = {
	C: "Les commandes CTCP y sont refusées pour un moment.",
	N: "Les changements de pseudo y sont bloqués pour un moment.",
	K: "Les demandes d'invitation y sont refusées pour un moment.",
	i: "Le salon passe sur invitation pour un moment.",
	R: "Le salon n'accepte plus que les comptes identifiés pour un moment.",
	M: "Seuls les comptes identifiés peuvent y parler pour un moment.",
};

/*
 * Avis du serveur a l'equipe du salon (floodprot.c:1848-1851) :
 * « *** Channel msg/noticeflood detected (limit is 60 per 15 seconds),
 * setting mode +m. Type "/MODE #aide +F" to get more information… ».
 * Rendu sans la commande /MODE (antiflood, §3.2 et §5.5, point 1).
 *
 * Toute autre NOTICE du serveur dans un salon passe aussi par ici : un
 * texte inconnu devient REPLI_AVIS (D-056), jamais l'anglais, jamais un
 * masque (la variante « setting mode +b ~time:…:<masque> », :1899-1901).
 */
export function translateServerNotice(texte, salon) {
	texte = texte || "";
	let m = /^\*\*\* Channel (\S+) detected \(limit is (\d+) per (\d+) seconds\), setting mode \+([A-Za-z])\./.exec(texte);
	let type = m ? TYPES_FLOOD[m[1]] : null;
	if (!type) {
		signaler("NOTICE", texte);
		return REPLI_AVIS;
	}
	let [, , limite, secondes, mode] = m;
	let phrase = "Flood détecté dans " + salon + " : plus de " + limite + " " + type + " en " + secondes + " secondes.";
	if (mode === "m") {
		let profil = Number(limite) === PROFIL_MODERATION.limite && Number(secondes) === PROFIL_MODERATION.secondes;
		phrase += profil
			? " Le salon est en mode modéré pendant " + DUREE_MODERATION_AUTO + "."
			: " Le salon est en mode modéré pour un moment.";
	} else if (MODES_FLOOD[mode]) {
		phrase += " " + MODES_FLOOD[mode];
	}
	return phrase;
}

/*
 * MODE pose par le serveur lui-meme sur un salon : +m de l'anti-flood
 * (floodprot.c:1861-1862), -m a l'echeance (:1766-1768). null pour tout
 * autre mode : la ligne habituelle s'affiche.
 */
export function translateServerMode(signe, mode) {
	if (mode !== "m") {
		return null;
	}
	return signe === "+" ? MODERATION_POSEE : MODERATION_LEVEE;
}

/*
 * Refus de set::restrict-channelmodes (D-062, « H ») : une NOTICE du serveur,
 * pas un numero (mode.c:1042-1048), « Setting/removing of channelmode(s)
 * 'H' has been disabled. ». null pour toute autre NOTICE.
 */
export const REGLAGE_EQUIPE = "Ce réglage est réservé à l'équipe du réseau.";

export function refusReglageReserve(texte) {
	return /^Setting\/removing of channelmode\(s\) '[^']*' has been disabled\.?$/.test(texte || "") ? REGLAGE_EQUIPE : null;
}

/* Refus que irc.isError ne compte pas (codes au-dela de 568). */
export function isRefusal(command) {
	return command === "696" || command === "972" || command === "974";
}

export { MESSAGES, MOTIFS };

import { html, render } from "./lib/index.js";
import App from "./components/app.js";

// La police des titres ne sert parfois qu'au premier menu ouvert : chargee des
// maintenant, elle est la si une coupure arrive avant (comme le logo du menu)
document.fonts?.load("600 1em 'Sora Variable'").catch(() => {});

render(html`<${App}/>`, document.body);

// Painel do canto superior direito: os botões dos menus (configurações, inventário/hangar, missões) juntos, com a
// moldura chanfrada dos painéis da HUD. Cada menu põe o seu botão aqui; a ordem na tela vem do CSS (#corner).
export const corner = document.createElement('div');
corner.id = 'corner';
document.body.append(corner);

# Perfil e aparência

## Como publicar
Extraia o ZIP e envie **todos** os arquivos para a raiz do repositório, substituindo os que já existem.
Os ícones, o worker do Mercado Pago e os demais arquivos continuam como estão.

## Onde fica
Menu da conta > **Meu perfil** ou **Aparência** (há um atalho também em Configurações).

## Limites
- Tudo fica **neste aparelho e neste navegador** (IndexedDB). Não sincroniza entre dispositivos.
- Fotos, banners e wallpapers **não entram no backup** do app.
- Limpar os dados do navegador apaga a personalização.
- As imagens salvas não são criptografadas pela senha.
- O app tem um acesso por navegador; apagar o acesso apaga também o perfil e a aparência.
- Imagens: PNG, JPG, WEBP ou GIF até 10 MB (foto até 8 MB). Fundo em vídeo: MP4 ou WEBM até 20 MB.
- A foto de perfil vira imagem parada; banner e wallpaper em GIF podem animar.

## Arquivos
- Novos: `perso.js`, `perso.css`, `wp-*.webp` (20 imagens)
- Alterados: `app.js` (dois itens no menu e limpeza ao apagar o acesso), `app.css` (o verde agora segue a cor escolhida), `index.html`

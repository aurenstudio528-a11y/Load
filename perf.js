/* Celular/tablet: a transição nativa fotografa a página inteira e engasga.
   Sem ela, o app troca de tela direto e o perf.css faz o deslize. */
if (matchMedia("(pointer: coarse)").matches) document.startViewTransition = undefined;

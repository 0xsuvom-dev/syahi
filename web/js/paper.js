// The paper behind the plain pages.

import { paintPaper } from "./texture.js";

const canvas = document.getElementById("texture");
const paint = () => paintPaper(canvas, "cream");
paint();
let width = innerWidth;
addEventListener("resize", () => { // phones also resize when their address bar hides
  if (innerWidth !== width) paint();
  width = innerWidth;
});

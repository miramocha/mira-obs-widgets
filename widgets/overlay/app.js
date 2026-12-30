// Overlay page: shows one saved layout and follows its changes. ?edit=1 loads the editor instead.

import { draw } from "./stage.js";
import { live } from "/shared/live.js";

const params = new URLSearchParams(location.search);
const layout = (params.get("layout") || "default").toLowerCase();

let onLayout = ({ items, shared }) => draw(items, shared);
if (params.has("edit")) {
  document.body.classList.add("edit");
  document.getElementById("panel").hidden = false;
  ({ onLayout } = await import("./edit.js"));
}
live(`/api/overlay?layout=${encodeURIComponent(layout)}`, onLayout);

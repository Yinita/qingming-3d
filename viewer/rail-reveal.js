const byId = id => document.getElementById(id);
const controls = byId("railControls");
const status = byId("railStatus");
const retry = byId("railRetry");
const pose = byId("railPose");
const move = byId("railMove");
const reset = byId("railReset");
const baseline = byId("railBaseline");
const position = byId("railPosition");

const embedded = parent !== window && new URLSearchParams(location.search).has("embedded");
if (embedded) {
  document.documentElement.dataset.embedded = "";
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") parent.postMessage("qingming-close-rail-reveal", location.origin);
  });
}

async function loadImage(name) {
  const image = new Image();
  image.fetchPriority = "high";
  image.src = `./rail-reveal/${name}.webp?v=1`;
  await image.decode();
  return image;
}

async function start() {
  status.textContent = "正在加载桥栏对比…";
  status.hidden = false;
  retry.hidden = true;
  try {
    const names = [baseline.value, "p3"];
    const [data, ...images] = await Promise.all([
      fetch("./rail-reveal/data.json?v=1", {priority:"high"}).then(response => {
        if (!response.ok) throw new Error("Rail reveal data unavailable");
        return response.json();
      }),
      ...names.map(loadImage),
    ]);
    const atlases = new Map(names.map((name, i) => [name, images[i]]));
    configure(data, atlases);
    controls.hidden = false;
    status.hidden = true;
  } catch {
    status.textContent = "桥栏对比暂时无法加载。";
    retry.hidden = false;
  }
}

function configure(data, atlases) {
  const { frame_width: width, frame_height: height, frame_count: count, zoom_xyxy: zoom, methods } = data;
  const last = count - 1;
  const [left, top, right, bottom] = zoom;
  const zoomWidth = right - left;
  const zoomHeight = bottom - top;
  const players = ["Left", "Right"].map(side => {
    const overview = byId(`rail${side}`);
    const detail = byId(`rail${side}Detail`);
    overview.width = width;
    overview.height = height;
    detail.width = zoomWidth;
    detail.height = zoomHeight;
    return [overview.getContext("2d"), detail.getContext("2d"), byId(`rail${side}Score`)];
  });
  pose.max = last;
  let running = 0;

  function draw([overview, detail, score], method, frame) {
    const image = atlases.get(method);
    if (!image) {
      overview.clearRect(0, 0, width, height);
      detail.clearRect(0, 0, zoomWidth, zoomHeight);
      score.textContent = "正在加载所选对照…";
      return;
    }
    const y = (method === "reference" ? 0 : frame) * height;
    overview.drawImage(image, 0, y, width, height, 0, 0, width, height);
    overview.strokeStyle = "#0a6759";
    overview.lineWidth = 1;
    overview.strokeRect(left + .5, top + .5, zoomWidth - 1, zoomHeight - 1);
    detail.drawImage(image, left, y + top, zoomWidth, zoomHeight, 0, 0, zoomWidth, zoomHeight);
    if (method === "reference") {
      score.textContent = "移箱前的无遮挡扫描，用于核对旧箱位置。";
    } else if (frame === last) {
      const { hole_mae_rgb_255: mae, rail_ink: rail, upright_ink: post } = methods[method];
      score.textContent = `孔内 RGB 误差 ${mae.toFixed(1)} / 255 · 横杆墨线 ${rail.retained}/${rail.count} · 立柱墨线 ${post.retained}/${post.count}`;
    } else {
      score.textContent = frame === 0 ? "货箱遮挡桥栏" : "货箱正在移动";
    }
  }

  function show(frame) {
    pose.value = frame;
    position.textContent = frame === 0 ? "原位" : frame === last ? "已移开" : `${Math.round(frame / last * 100)}%`;
    pose.setAttribute("aria-valuetext", position.textContent);
    draw(players[0], baseline.value, frame);
    draw(players[1], "p3", frame);
    reset.disabled = frame === 0;
    move.textContent = frame === last ? "重播移箱" : "移开货箱";
  }

  function stop() {
    cancelAnimationFrame(running);
    running = 0;
  }

  const follow = byId("railFollow");
  let missionFrame = 0;
  function preview() {
    stop();
    follow.checked = false;
  }
  pose.oninput = () => { preview(); show(Number(pose.value)); };
  let lastBaseline = baseline.value;
  baseline.onchange = async () => {
    const name = baseline.value;
    status.hidden = true;
    if (!atlases.has(name)) {
      baseline.disabled = true;
      show(Number(pose.value));
      try {
        atlases.set(name, await loadImage(name));
      } catch {
        baseline.value = lastBaseline;
        status.textContent = "这张对照暂时无法加载，再次选择可重试。";
        status.hidden = false;
      } finally {
        baseline.disabled = false;
      }
    }
    lastBaseline = baseline.value;
    show(Number(pose.value));
  };
  reset.onclick = () => { preview(); show(0); };
  move.onclick = () => {
    preview();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      show(last);
      return;
    }
    const initial = Number(pose.value) === last ? 0 : Number(pose.value);
    show(initial);
    const began = performance.now();
    function tick(now) {
      const frame = Math.min(last, initial + Math.floor((now - began) / 95));
      if (Number(pose.value) !== frame) show(frame);
      running = frame < last ? requestAnimationFrame(tick) : 0;
    }
    running = requestAnimationFrame(tick);
  };
  show(0);
  if (embedded) {
    byId("railLink").hidden = false;
    follow.onchange = () => {
      if (follow.checked) { stop(); show(missionFrame); }
    };
    window.addEventListener("message", event => {
      if (event.origin !== location.origin || event.source !== parent ||
          event.data?.type !== "qingming-crate-pose" || !Number.isFinite(event.data.fraction)) return;
      missionFrame = Math.round(last * Math.min(1, Math.max(0, event.data.fraction)));
      if (event.data.opening) follow.checked = true;
      if (follow.checked) { stop(); show(missionFrame); }
    });
    parent.postMessage("qingming-rail-ready", location.origin);
  }
}

retry.onclick = start;
start();

async function render(stage) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  stage.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  const { linGrad, fillBox, fillPath } = core(ctx);

  fillBox(linGrad(0, 0, 0, 512, 0, "#dcecf2", 0.55, "#f5eee0", 1, "#d9cbb3"), 0, 0, 512, 512);

  fillPath("#d7c8aa", 'M', 0, 386, 'Q', 125, 362, 245, 388, 'Q', 380, 355, 512, 384, 'L', 512, 512, 'L', 0, 512, 'Z');
  fillBox("rgba(120,93,57,.12)", 0, 386, 512, 126);

  drawScene(ctx, {
    entities: [
      { id: "candles", object: "candle", count: 2, attrs: ["white"] },
      { id: "koalas", object: "koala", count: 3, attrs: [] }
    ],
    relations: [
      { a: "koalas", rel: "right_of", b: "candles" }
    ]
  });
}
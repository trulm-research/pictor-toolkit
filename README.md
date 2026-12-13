# Pictor toolkit: a tool library for code-based image generation

[Pictor-27B](https://huggingface.co/CodeImageGen/Pictor-27B) answers an image prompt by writing a JavaScript canvas
program. This package gives it tools to call instead of drawing every shape by hand:

- **146 ready-made objects** (plus running poses for 19 animals), each drawn by Pictor-27B itself and kept only if a
  vision judge recognised it.
- **A scene tool** that places library objects so that counts, colours, materials and positions come out as the
  prompt states them.
- **A pipeline** that picks how to handle each prompt, renders every program, and repairs or falls back when one
  fails, so a prompt ends in an image.

This repository is code only: the library, the pipeline and the renderer. The model is on Hugging Face:
[Pictor-27B-4bit](https://huggingface.co/viswamaicoe/Pictor-27B-4bit) (16.7 GiB, the checkpoint all results here were
measured on) or the original [Pictor-27B](https://huggingface.co/CodeImageGen/Pictor-27B) (fp16, 50 GiB).

![two cows grazing in front of a red barn at sunrise](examples/farm_sunrise.png)

*"two cows grazing in front of a red barn at sunrise, a tractor in the field and mountains in the distance". The cows
and the tractor are library objects; the model drew the rest. 2,810 output tokens. The program is
[examples/farm_sunrise.js](examples/farm_sunrise.js).*

## Results

One sample per prompt, Pictor-27B-4bit, scored with the GenEval2 soft-TIFA judge (Qwen3-VL-8B). GM is
the mean over prompts of the geometric mean of the per-question scores, times 100. Both sets were unseen during
development. The interval is a paired bootstrap 95% interval.

| 200 prompts each | model alone | with the toolkit | difference |
|---|---|---|---|
| GenEval2, a held-out quarter of the 800 prompts | 44.6 | **66.8** | +22.2 (+15.9 to +28.6) |
| GenEval2-style prompts over the newer library objects | 58.6 | **68.3** | +9.7 (+2.8 to +16.7) |

| | model alone | with the toolkit |
|---|---|---|
| Prompts that end in an image | 193 and 195 of 200 | 200 and 200 of 200 |
| Output tokens per image | 4,054 and 3,716 | 450 and 492 |
| Time per image, 16 at once on one DGX Spark | about 26 s | about 7 s |

On free-form prompts (a scene with a library object in it, like the farm above) the toolkit is not shown to be better
than the model alone. On an unseen set of 60 such prompts, an earlier version scored 85.9 against 90.2 (difference
−4.3, interval −13.4 to +4.9). The current version scores 91.3 against 89.2 on the 100 prompts it was developed on,
with about 40% fewer tokens; it has not been tested on a fresh set.

## How a prompt is handled

| kind | when | what the model writes |
|---|---|---|
| scene | every word is a library object, a number, a colour or material, or a relation word | a background and one `drawScene` call |
| compose | a library object appears among other things | its own drawing, with `drawObject` calls for library objects |
| plain | no library object is named | its own drawing, no tools |

A scene program looks like this ([examples/koalas_candles.js](examples/koalas_candles.js), 372 tokens):

```js
drawScene(ctx, {
  entities: [
    { id: "candles", object: "candle", count: 2, attrs: ["white"] },
    { id: "koalas", object: "koala", count: 3, attrs: [] }
  ],
  relations: [{ a: "koalas", rel: "right_of", b: "candles" }]
});
```

The scene tool also reads the prompt and corrects the spec against it (a missing object, a wrong count, an attribute
or relation the prompt does not state). Every program is rendered; one that fails is tried again in this order:
repair (the error is shown to the model), then the model alone, then the model alone with another seed.

## Use

Requirements: a GPU that runs Pictor-27B under [vLLM](https://github.com/vllm-project/vllm) (tested with vLLM 0.27.1,
torch 2.13), Node.js 18 or later, and Chrome or Chromium for the renderer.

```bash
npm install
```

```bash
python generate.py --model viswamaicoe/Pictor-27B-4bit --prompt "a cat sleeping on a couch next to a lamp, a rainy evening outside the window" --out out
```

- `--model` takes a Hugging Face id or a local folder. Without it the original `CodeImageGen/Pictor-27B` (fp16, 50 GiB) is used.
- `--prompts file.txt` reads one prompt per line; programs are generated 16 at a time.
- `--plain` runs the model alone, for comparison.
- `--render program.js --prompt "..."` renders a saved program with the library and needs no GPU:

```bash
python generate.py --render examples/farm_sunrise.js --prompt "two cows grazing in front of a red barn at sunrise, a tractor in the field and mountains in the distance" --out out
```

Output: `out/p000.png`, `out/p000.js` (the model's program) and `out/gen.jsonl` (kind, route, tokens, every attempt).
The rendered image is `tools/bundle.js` followed by the program, with `globalThis.__PROMPT` set to the prompt.

If puppeteer has no Chrome for your platform (linux-arm64, for one), set `PUPPETEER_EXECUTABLE_PATH` to a Chromium
binary. A Chromium installed by Playwright under `~/.cache/ms-playwright` is found without it.

### Making the 4-bit weights

Pictor-27B-4bit was made from the fp16 release with:

```bash
python quantize_int4.py /path/to/Pictor-27B /path/to/Pictor-27B-4bit
```

It rounds each weight to the nearest of 16 levels, in groups of 128, with no calibration data. Embeddings, the output
head and norms stay fp16.

## Files

| | |
|---|---|
| `generate.py` | the pipeline: prompt to program to image |
| `tools/bundle.js` | the library, as one script that goes in front of a program |
| `tools/scene.txt`, `tools/compose.txt` | the tool descriptions added to the system prompt |
| `protocol.json` | the model's system prompt and decoding settings |
| `renderer/` | headless-Chrome renderer |
| `src/` | what `tools/bundle.js` is built from: `node src/build_bundle.mjs` |
| `quantize_int4.py` | fp16 checkpoint to 4-bit |
| `examples/` | sample images and their programs |

## Library objects

airplane, apple, backpack, bagel, balloon, banana, barn, basket, bear, bed, bee, bell, bench, bicycle, bird, boat,
book, bottle, bowl, bridge, broccoli, bucket, bus, bush, butterfly, cactus, cake, camel, camera, candle, car, carrot,
castle, cat, chair, chicken, church, clock, cookie, couch, cow, crab, crocodile, croissant, crown, cup, deer, dog,
dolphin, donut, door, dragon, drum, duck, eagle, elephant, fence, fish, flamingo, flower, fork, fox, frog, giraffe,
guitar, hammer, hat, helicopter, horse, house, igloo, kangaroo, key, kite, koala, ladder, lamp, laptop, lemon,
lighthouse, lion, log, mailbox, monkey, motorcycle, mushroom, octopus, orange, owl, panda, parrot, pear, pencil,
penguin, piano, pig, pizza, pumpkin, pyramid, rabbit, raccoon, robot, rock, rocket, rooster, sailboat, sandwich,
scarecrow, scissors, shark, sheep, ship, shoe, skateboard, sled, snail, snake, snowman, spider, spoon, squirrel,
strawberry, suitcase, swan, table, teapot, telescope, tent, tiger, tomato, toy, tractor, train, tree, truck, trumpet,
turtle, umbrella, vase, violin, watermelon, whale, wheelbarrow, windmill, wolf, zebra

![the newer library objects](examples/library_objects.png)

## Limits

- The images are vector-style illustrations, not photographs.
- All scores are one sample per prompt, from an automatic judge.
- The gain is on prompts made of library objects. Other prompts go to the model as before.
- Some library drawings are weak inside scenes: laptop, eagle, watermelon, barn, whale, tomato, pizza, swan, banana,
  tiger, chicken.
- Counts of seven, glass/metal/wooden looks and "playing with" are still often wrong.
- Programs are run in a headless browser. Treat a generated program as untrusted code.

More example images: [examples/six_prompts.png](examples/six_prompts.png) (six everyday prompts, two attempts each).

## Credits and licence

Apache-2.0. The model, the renderer and the system prompt are from
[Code-based Image Generation: Benchmarking, Baselines, and Improved Rewards](https://arxiv.org/abs/2612.02434)
([code](https://github.com/codeimagegen/codeimagegen)); see `NOTICE`.

```bibtex
@article{wang2026codeimagegen,
  title   = {Code-based Image Generation: Benchmarking, Baselines, and Improved Rewards},
  author  = {Wang, Nicole and Liang, Zhanhao and Leng, Xingjian and Zheng, Liang},
  journal = {arXiv preprint arXiv:2612.02434},
  year    = {2026}
}
```

"""Write Pictor-27B as a GPTQ-format int4 checkpoint by plain round-to-nearest (no calibration), symmetric, group 128 --
the configuration the harness measured as near-lossless -- so vLLM serves it with its Marlin int4 kernels.

Quantized: every attention / DeltaNet / MLP projection in the 64 decoder layers. Kept fp16: embeddings, lm_head, norms,
DeltaNet conv/decay params and in_proj_a/b (48 rows each, below Marlin's 64-row tile; 24M params in all). The MTP head is
dropped (this checkpoint is for plain decoding).
  python quantize_int4.py /path/to/Pictor-27B /path/to/Pictor-27B-4bit
"""
import json
import shutil
import sys
from pathlib import Path

import torch
from safetensors import safe_open
from safetensors.torch import save_file

QUANT = ["self_attn.q_proj", "self_attn.k_proj", "self_attn.v_proj", "self_attn.o_proj",
         "linear_attn.in_proj_qkv", "linear_attn.in_proj_z", "linear_attn.out_proj",
         "mlp.gate_proj", "mlp.up_proj", "mlp.down_proj"]
G = 128


def quantize(w):
    """w [out, in] fp16 -> GPTQ v1 tensors (qweight [in/8, out] int32, qzeros [in/G, out/8] int32, scales [in/G, out])."""
    out_f, in_f = w.shape
    wt = w.float().T.reshape(in_f // G, G, out_f)                          # [groups, G, out]
    scale = (wt.abs().amax(1, keepdim=True) * 2 / 15).clamp_min(1e-10)       # AutoGPTQ sym: (max - min) / 15, min = -max
    q = (torch.round(wt / scale) + 8).clamp(0, 15).to(torch.int32).reshape(in_f, out_f)
    q = q.reshape(in_f // 8, 8, out_f)
    qweight = torch.zeros(in_f // 8, out_f, dtype=torch.int32)
    for j in range(8):
        qweight |= q[:, j, :] << (4 * j)
    qzeros = torch.full((in_f // G, out_f // 8), 0x77777777, dtype=torch.int32)   # v1 stores zero - 1 = 7 per nibble
    scales = scale.reshape(in_f // G, out_f).to(torch.float16)
    g_idx = torch.arange(in_f, dtype=torch.int32) // G
    return qweight, qzeros, scales, g_idx


def dequantize(qweight, scales):
    """Inverse of quantize, for the self-check."""
    in8, out_f = qweight.shape
    q = torch.stack([(qweight >> (4 * j)) & 15 for j in range(8)], 1).reshape(in8 * 8, out_f).float() - 8
    return (q.reshape(-1, G, out_f) * scales.float()[:, None, :]).reshape(in8 * 8, out_f).T


def main(src, dst):
    src, dst = Path(src), Path(dst)
    dst.mkdir(parents=True, exist_ok=True)
    index = json.loads((src / "model.safetensors.index.json").read_text())
    new_map, total_in, total_out = {}, 0, 0
    for shard in sorted(set(index["weight_map"].values())):
        if "mtp" in shard:
            continue
        tensors = {}
        with safe_open(src / shard, "pt") as f:
            for k in f.keys():
                if k.startswith("mtp."):
                    continue
                t = f.get_tensor(k)
                total_in += t.numel() * t.element_size()
                base = k[:-len(".weight")] if k.endswith(".weight") else None
                if base and ".layers." in k and any(base.endswith(m) for m in QUANT):
                    qw, qz, sc, gi = quantize(t)
                    if len(tensors) % 50 == 0:      # spot-check packing on some matrices
                        err = (dequantize(qw, sc) - t.float()).norm() / t.float().norm()
                        print(f"{k}: rel err {err:.4f}", flush=True)
                    tensors.update({f"{base}.qweight": qw, f"{base}.qzeros": qz, f"{base}.scales": sc, f"{base}.g_idx": gi})
                else:
                    tensors[k] = t
        for k, t in tensors.items():
            new_map[k] = shard
            total_out += t.numel() * t.element_size()
        save_file(tensors, dst / shard, metadata={"format": "pt"})
        print(f"wrote {shard}", flush=True)
    (dst / "model.safetensors.index.json").write_text(json.dumps({"metadata": {"total_size": total_out}, "weight_map": new_map}, indent=1))
    cfg = json.loads((src / "config.json").read_text())
    cfg["quantization_config"] = {"quant_method": "gptq", "bits": 4, "group_size": G, "desc_act": False, "sym": True,
                                  "checkpoint_format": "gptq", "lm_head": False,
                                  "modules_in_block_to_quantize": [QUANT]}
    (dst / "config.json").write_text(json.dumps(cfg, indent=2))
    for name in ("tokenizer.json", "tokenizer_config.json", "chat_template.jinja", "generation_config.json"):
        if (src / name).exists():
            shutil.copy(src / name, dst / name)
    print(f"bytes in {total_in/1e9:.1f} GB -> out {total_out/1e9:.1f} GB")


if __name__ == "__main__":
    main(*sys.argv[1:3])

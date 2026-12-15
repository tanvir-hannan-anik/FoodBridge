"""Train a small PyTorch MLP waste-risk model and publish its weights as JSON.

6 -> 16 (ReLU) -> 8 (ReLU) -> 1 (sigmoid), standardised inputs. The app evaluates the exported
layers in TypeScript (src/lib/insights/waste-risk.ts, payload type "mlp") and prefers it over the
logistic model when present.

    python -m foodbridge_data.ml.train_waste_mlp [--synthetic] [--no-publish]
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

import numpy as np
import torch
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split
from torch import nn

from .. import extract
from ..api import publish_model
from .features import FEATURES


class WasteMLP(nn.Module):
    def __init__(self, n_features: int = len(FEATURES)) -> None:
        super().__init__()
        self.net = nn.Sequential(nn.Linear(n_features, 16), nn.ReLU(), nn.Linear(16, 8), nn.ReLU(), nn.Linear(8, 1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:  # logits
        return self.net(x).squeeze(-1)


def train(synthetic: bool, epochs: int = 300) -> tuple[dict, dict[str, float]]:
    df = extract.synthetic_inventory_outcomes() if synthetic else extract.inventory_outcomes()
    X, y = df[FEATURES].to_numpy(dtype=np.float32), df["wasted"].to_numpy(dtype=np.float32)
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.25, random_state=0, stratify=y)
    mean, scale = X_train.mean(0), X_train.std(0) + 1e-6
    torch.manual_seed(0)
    model = WasteMLP()
    optimiser = torch.optim.Adam(model.parameters(), lr=0.01, weight_decay=1e-4)
    loss_fn = nn.BCEWithLogitsLoss(pos_weight=torch.tensor((1 - y_train.mean()) / max(y_train.mean(), 1e-6)))
    xt, yt = torch.tensor((X_train - mean) / scale), torch.tensor(y_train)
    for _ in range(epochs):
        optimiser.zero_grad()
        loss = loss_fn(model(xt), yt)
        loss.backward()
        optimiser.step()
    with torch.no_grad():
        proba = torch.sigmoid(model(torch.tensor((X_test - mean) / scale))).numpy()
    linears = [m for m in model.net if isinstance(m, nn.Linear)]
    activations = ["relu", "relu", "sigmoid"]
    payload = {
        "type": "mlp",
        "features": FEATURES,
        "scaler": {"mean": mean.tolist(), "scale": scale.tolist()},
        "layers": [{"weight": l.weight.detach().tolist(), "bias": l.bias.detach().tolist(), "activation": a} for l, a in zip(linears, activations)],
    }
    return payload, {"roc_auc": float(roc_auc_score(y_test, proba)), "final_loss": float(loss.item()), "rows": float(len(df))}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--synthetic", action="store_true")
    parser.add_argument("--no-publish", action="store_true")
    parser.add_argument("--epochs", type=int, default=300)
    args = parser.parse_args()
    payload, metrics = train(args.synthetic, args.epochs)
    version = datetime.now(timezone.utc).strftime("%Y%m%d%H%M") + ("-synthetic" if args.synthetic else "")
    print(f"waste_risk_mlp@{version}", metrics)
    if not args.no_publish:
        print(publish_model("waste_risk_mlp", version, f"PyTorch {torch.__version__} MLP", payload, metrics))


if __name__ == "__main__":
    main()

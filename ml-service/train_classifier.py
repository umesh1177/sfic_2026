"""
Fast & Efficient Training Script for Navsari Waste Classifier
Backbone: EfficientNet-B0 with Anti-Overfitting Regularization
SIH Problem Statement: PS000089 - My Clean Navsari
"""

import os
import sys
import time
import json
import math
import copy
import random
import shutil
import argparse
from typing import List, Dict, Optional

import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, Dataset
import torchvision.models as models
import torchvision.transforms as transforms
from torchvision.datasets import ImageFolder
from PIL import Image, ImageDraw, ImageOps

from model import NavsariWasteNet, CIVIC_CATEGORIES, VALID_CIVIC_CATEGORIES
from preprocess import preprocess_cv_image


# ---------------------------------------------------------------------
# 1. AUTO-SPLIT & BOOTSTRAP DATASET GENERATOR
# ---------------------------------------------------------------------

def auto_split_dataset_if_needed(data_dir: str, val_ratio: float = 0.20):
    """
    Automatic Smart Train/Val Split:
      - If user dumps images in `data/train/<category>` or `data/dataset/<category>`,
        this automatically splits 80% into `train/` and 20% into `val/`.
      - If user already placed custom images in both `train/` and `val/`, their manual split is respected!
    """
    train_dir = os.path.join(data_dir, "train")
    val_dir = os.path.join(data_dir, "val")
    dataset_dir = os.path.join(data_dir, "dataset")

    # Case A: If user provided a single data/dataset/ directory
    if os.path.exists(dataset_dir) and os.path.isdir(dataset_dir):
        print("[DATA PREP] Detected single `data/dataset/` folder. Auto-splitting 80% train / 20% val...")
        for cat_folder in os.listdir(dataset_dir):
            src_cat_path = os.path.join(dataset_dir, cat_folder)
            if not os.path.isdir(src_cat_path):
                continue
            images = [f for f in os.listdir(src_cat_path) if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp'))]
            if not images:
                continue
            random.seed(42)
            random.shuffle(images)
            split_idx = max(1, int(len(images) * (1.0 - val_ratio)))
            train_imgs = images[:split_idx]
            val_imgs = images[split_idx:]

            dst_train_cat = os.path.join(train_dir, cat_folder)
            dst_val_cat = os.path.join(val_dir, cat_folder)
            os.makedirs(dst_train_cat, exist_ok=True)
            os.makedirs(dst_val_cat, exist_ok=True)

            for img in train_imgs:
                shutil.copy2(os.path.join(src_cat_path, img), os.path.join(dst_train_cat, img))
            for img in val_imgs:
                shutil.copy2(os.path.join(src_cat_path, img), os.path.join(dst_val_cat, img))
        return

    # Case B: Traverse train_dir (including inside Invalid_Categories/) and split any leaf class folder
    if os.path.exists(train_dir):
        for dirpath, dirs, files in os.walk(train_dir):
            if dirpath == train_dir:
                continue
            # If this folder has subdirectories (e.g. Invalid_Categories has Clean_Not_Garbage etc.), don't split the wrapper
            if dirs:
                continue
            rel_path = os.path.relpath(dirpath, train_dir)
            cat_train_path = dirpath
            cat_val_path = os.path.join(val_dir, rel_path)
            train_files = [f for f in os.listdir(cat_train_path) if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')) and not f.startswith("bootstrap_")]
            val_files = [f for f in os.listdir(cat_val_path) if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')) and not f.startswith("bootstrap_")] if os.path.exists(cat_val_path) else []

            # If user provided real images in train but none in val, auto-split 20% to val!
            if len(train_files) >= 5 and len(val_files) == 0:
                print(f"[DATA PREP] Category '{rel_path}' has {len(train_files)} images in train with 0 in val. Auto-splitting 20% to val/...")
                os.makedirs(cat_val_path, exist_ok=True)
                for f in os.listdir(cat_val_path):
                    if f.startswith("bootstrap_"):
                        try: os.remove(os.path.join(cat_val_path, f))
                        except Exception: pass
                for f in os.listdir(cat_train_path):
                    if f.startswith("bootstrap_"):
                        try: os.remove(os.path.join(cat_train_path, f))
                        except Exception: pass

                random.seed(42)
                random.shuffle(train_files)
                num_val = max(1, int(len(train_files) * val_ratio))
                val_selected = train_files[:num_val]
                for vf in val_selected:
                    shutil.move(os.path.join(cat_train_path, vf), os.path.join(cat_val_path, vf))


def bootstrap_sample_dataset(data_dir: str):
    """
    Ensures data/train and data/val have sample images across all categories
    so training can be verified immediately even before the user provides the final dataset.
    """
    palette = {
        "Littering": ((160, 140, 90), "PLASTIC\nBOTTLE LITTER"),
        "Open_Garbage_Dumping": ((140, 100, 70), "OPEN DUMP\nHEAP"),
        "Overflowing_Dustbin": ((80, 120, 90), "DUSTBIN\nOVERFLOW"),
        "Drainage_Waste_Accumulation": ((40, 75, 95), "CHOKED DRAIN\nSEWAGE"),
        "Other_Cleanliness_Issues": ((120, 90, 80), "OTHER CLEANLINESS\nISSUES"),
        "Potholes_Degraded_Road": ((95, 95, 100), "POTHOLE\nDEGRADED ROAD"),
        "Fallen_Tree_Blockage": ((60, 110, 60), "FALLEN TREE\nROAD BLOCKAGE"),
        "Railing_Parapet_Damaged": ((130, 100, 110), "DAMAGED RAILING\nPARAPET"),
        "Road_Overtopped_Waterlogging": ((50, 90, 140), "WATERLOGGED ROAD\nFLOODING"),
        "Clean_Not_Garbage": ((70, 160, 80), "CLEAN STREET\nNO LITTER"),
        "Garbage_Sketch": ((200, 200, 200), "SKETCH / DRAWING\nNOT REAL PHOTO"),
        "Non_Overflowed_Dustbin": ((90, 110, 130), "NORMAL BIN\nNOT OVERFLOWED")
    }

    for split, count in [("train", 12), ("val", 4)]:
        split_dir = os.path.join(data_dir, split)
        os.makedirs(split_dir, exist_ok=True)
        for cat in CIVIC_CATEGORIES:
            cat_clean = cat.replace(" / ", "_").replace("-", "_").replace(" ", "_")
            if cat == "Garbage Sketch / Drawing":
                cat_clean = "Garbage_Sketch"
            if cat in ["Clean / Not Garbage", "Garbage Sketch / Drawing", "Non-Overflowed Dustbin"]:
                cat_folder = os.path.join(split_dir, "Invalid_Categories", cat_clean)
            else:
                cat_folder = os.path.join(split_dir, cat_clean)
            os.makedirs(cat_folder, exist_ok=True)

            existing = [f for f in os.listdir(cat_folder) if f.lower().endswith(('.jpg', '.jpeg', '.png'))]
            if len(existing) == 0:
                base_color, label = palette.get(cat_clean, ((100, 100, 100), cat))
                for i in range(count):
                    r = min(255, max(0, base_color[0] + (i * 7) % 40 - 20))
                    g = min(255, max(0, base_color[1] + (i * 9) % 40 - 20))
                    b = min(255, max(0, base_color[2] + (i * 11) % 40 - 20))
                    img = Image.new("RGB", (256, 256), color=(r, g, b))
                    draw = ImageDraw.Draw(img)
                    for k in range(5):
                        draw.rectangle([20 + k*10, 30 + k*15, 230 - k*8, 220 - k*12], outline=(255, 255, 255), width=2)
                    draw.text((30, 110), f"{label}\nSample #{i+1}", fill=(255, 255, 255))
                    img.save(os.path.join(cat_folder, f"bootstrap_{i+1}.jpg"), quality=90)


# ---------------------------------------------------------------------
# 2. DATA AUGMENTATION PIPELINE (Anti-Overfitting & Label Mapping)
# ---------------------------------------------------------------------

def get_civic_category_index(folder_name: str) -> int:
    """Strict canonical mapping between directory folder name and CIVIC_CATEGORIES index."""
    clean_name = folder_name.replace("_", " ").lower().strip()
    mappings = {
        "overflowing dustbin": "Overflowing Dustbin",
        "open garbage dumping": "Open Garbage Dumping",
        "littering": "Littering",
        "drainage waste accumulation": "Drainage / Waste Accumulation",
        "clean not garbage": "Clean / Not Garbage",
        "floor": "Clean / Not Garbage",
        "clean floor": "Clean / Not Garbage",
        "surroundings": "Clean / Not Garbage",
        "surrounding": "Clean / Not Garbage",
        "clean surroundings": "Clean / Not Garbage",
        "garbage sketch": "Garbage Sketch / Drawing",
        "sketch": "Garbage Sketch / Drawing",
        "drawing": "Garbage Sketch / Drawing",
        "non overflowed dustbin": "Non-Overflowed Dustbin",
        "non-overflowed dustbin": "Non-Overflowed Dustbin",
        "normal dustbin": "Non-Overflowed Dustbin",
        "other cleanliness issues": "Other Cleanliness Issues",
        "other cleanliness": "Other Cleanliness Issues",
        "potholes degraded road": "Potholes / Degraded Road",
        "potholes": "Potholes / Degraded Road",
        "pothole": "Potholes / Degraded Road",
        "fallen tree blockage": "Fallen Tree / Blockage",
        "fallen tree": "Fallen Tree / Blockage",
        "railing parapet damaged": "Railing / Parapet Damaged",
        "railing": "Railing / Parapet Damaged",
        "road overtopped waterlogging": "Road Overtopped / Waterlogging",
        "waterlogging": "Road Overtopped / Waterlogging",
        "road overtopped": "Road Overtopped / Waterlogging"
    }
    for k, v in mappings.items():
        if k in clean_name or clean_name in k:
            if v in CIVIC_CATEGORIES:
                return CIVIC_CATEGORIES.index(v)

    for idx, cat in enumerate(CIVIC_CATEGORIES):
        c_clean = cat.replace(" / ", " ").replace("-", " ").replace(" ", "").lower()
        if c_clean in clean_name.replace(" ", "") or clean_name.replace(" ", "") in c_clean:
            return idx
    for idx, cat in enumerate(CIVIC_CATEGORIES):
        folder_clean = cat.replace(" / ", "_").replace("-", "_").replace(" ", "_").lower()
        if folder_name.lower() == folder_clean:
            return idx
    raise ValueError(f"Unknown folder '{folder_name}' not in CIVIC_CATEGORIES: {CIVIC_CATEGORIES}")


class PreprocessedDataset(Dataset):
    """Recursively collects images from root, supporting nested folders like Invalid_Categories/."""
    def __init__(self, root: str, transform=None, is_training: bool = True, shared_cache: Dict[str, Image.Image] = None):
        self.root = root
        self.transform = transform
        self.is_training = is_training
        self.samples = []
        self._cache: Dict[str, Image.Image] = shared_cache if shared_cache is not None else {}

        valid_exts = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
        real_samples_by_class: Dict[str, List] = {c: [] for c in CIVIC_CATEGORIES}
        bootstrap_samples_by_class: Dict[str, List] = {c: [] for c in CIVIC_CATEGORIES}
        class_tally = {c: 0 for c in CIVIC_CATEGORIES}

        for dirpath, dirs, filenames in os.walk(root):
            folder_name = os.path.basename(dirpath)
            # Skip root directory and wrapper group folders like Invalid_Categories
            if folder_name in (os.path.basename(root), "Invalid_Categories", "invalid_categories", "Invalid"):
                continue

            try:
                civic_idx = get_civic_category_index(folder_name)
            except ValueError:
                continue

            cat_name = CIVIC_CATEGORIES[civic_idx]
            folder_real_samples = []
            for fname in filenames:
                ext = os.path.splitext(fname)[1].lower()
                if ext in valid_exts and not fname.startswith("."):
                    full_path = os.path.join(dirpath, fname)
                    if fname.startswith("bootstrap_"):
                        bootstrap_samples_by_class[cat_name].append((full_path, civic_idx))
                    else:
                        folder_real_samples.append((full_path, civic_idx))

            # Preserve strong representation for newly added minority subfolders (e.g. Surroundings, Floor)
            if self.is_training and len(folder_real_samples) > 0:
                if folder_name.lower() in ("surroundings", "surrounding"):
                    folder_real_samples = folder_real_samples * 5
                elif folder_name.lower() in ("floor",) and len(folder_real_samples) < 150:
                    folder_real_samples = folder_real_samples * 2
            real_samples_by_class[cat_name].extend(folder_real_samples)

        # Assemble samples: prioritize real photos; use bootstrap only if category has 0 real photos
        for cat_name in CIVIC_CATEGORIES:
            r_samples = real_samples_by_class[cat_name]
            b_samples = bootstrap_samples_by_class[cat_name]

            if len(r_samples) > 0:
                if self.is_training and len(r_samples) < 150:
                    # Oversample minority class to prevent gradient starvation
                    multiplier = math.ceil(150 / len(r_samples))
                    selected = (r_samples * multiplier)[:150]
                else:
                    selected = r_samples
            else:
                if self.is_training and len(b_samples) > 0 and len(b_samples) < 150:
                    multiplier = math.ceil(150 / len(b_samples))
                    selected = (b_samples * multiplier)[:150]
                else:
                    selected = b_samples

            self.samples.extend(selected)
            class_tally[cat_name] = len(selected)

        if is_training:
            print(f"[DATASET SCAN] Found {len(self.samples)} training samples across {len(CIVIC_CATEGORIES)} classes:")
            for cat, count in class_tally.items():
                real_cnt = len(real_samples_by_class[cat])
                print(f"  - {cat:30}: {count} samples ({real_cnt} real images)")
        else:
            print(f"[VAL SCAN] Found {len(self.samples)} validation images across {len(CIVIC_CATEGORIES)} classes:")
            for cat, count in class_tally.items():
                print(f"  - {cat:30}: {count} images")

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, idx):
        path, target_label = self.samples[idx]
        img_prep = self._cache.get(path)
        if img_prep is None:
            with open(path, "rb") as f:
                img = ImageOps.exif_transpose(Image.open(f)).convert("RGB")
            # Apply CLAHE & Median filter once and cache the resized 224x224 PIL image in RAM
            img_prep = preprocess_cv_image(img, target_size=(224, 224), use_clahe=True, use_median=True)
            self._cache[path] = img_prep

        if self.transform:
            img_tensor = self.transform(img_prep)
        else:
            img_tensor = transforms.ToTensor()(img_prep)

        return img_tensor, target_label


# ---------------------------------------------------------------------
# 3. TRAINING LOOP WITH EARLY STOPPING & COSINE SCHEDULING
# ---------------------------------------------------------------------

def train_waste_model(
    data_dir: str = "data",
    output_weights: str = "weights/waste_efficientnet_navsari.pt",
    output_prototypes: str = "weights/online_prototypes.json",
    epochs: int = 10,
    batch_size: int = 8,
    lr: float = 0.0003,
    patience: int = 3,
    start_epoch: int = 1,
    export_only: bool = False,
    incremental_new: bool = False,
    retrain_categories: Optional[List[str]] = None
):
    print("=" * 70)
    print("  MY CLEAN NAVSARI - Fast EfficientNet-B0 Waste Classifier Training")
    print(f"  Target Classes ({len(CIVIC_CATEGORIES)}):")
    for i, c in enumerate(CIVIC_CATEGORIES):
        print(f"    [{i}] {c}")
    print("=" * 70)

    device = torch.device("cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu"))
    print(f"[COMPUTE] Training on device: {device}")

    # Smart auto-split user dataset if provided in single folder
    auto_split_dataset_if_needed(data_dir)

    # Ensure dataset is ready
    bootstrap_sample_dataset(data_dir)

    train_path = os.path.join(data_dir, "train")
    val_path = os.path.join(data_dir, "val")

    # Anti-Overfitting Data Augmentation
    train_transforms = transforms.Compose([
        transforms.RandomResizedCrop(224, scale=(0.80, 1.0)),
        transforms.RandomRotation(degrees=15),
        transforms.RandomHorizontalFlip(p=0.5),
        transforms.ColorJitter(brightness=0.20, contrast=0.20, saturation=0.20),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
    ])

    val_transforms = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
    ])

    train_ds = PreprocessedDataset(train_path, transform=train_transforms, is_training=True)
    val_ds = PreprocessedDataset(val_path, transform=val_transforms, is_training=False)

    ckpt_mtime = os.path.getmtime(output_weights) if os.path.exists(output_weights) else 0.0
    newly_added_items: List[tuple] = []
    affected_classes = set()
    target_retrain_indices = set()

    if retrain_categories:
        for rc in retrain_categories:
            rc_clean = rc.replace("_", " ").lower().strip()
            for idx, cat_name in enumerate(CIVIC_CATEGORIES):
                if cat_name.lower() == rc_clean or cat_name.replace(" / ", " ").lower() == rc_clean:
                    target_retrain_indices.add(idx)
                    affected_classes.add(cat_name)
                    break

    if target_retrain_indices:
        seen_paths = set()
        target_by_cls: Dict[int, List[tuple]] = {i: [] for i in target_retrain_indices}
        replay_by_cls: Dict[int, List[tuple]] = {i: [] for i in range(len(CIVIC_CATEGORIES)) if i not in target_retrain_indices}
        for path, c_idx in train_ds.samples:
            if path in seen_paths:
                continue
            seen_paths.add(path)
            fname = os.path.basename(path)
            if fname.startswith("bootstrap_"):
                continue
            if c_idx in target_retrain_indices:
                target_by_cls[c_idx].append((path, c_idx))
            else:
                replay_by_cls[c_idx].append((path, c_idx))

        rng = random.Random(42)
        retrain_samples: List[tuple] = []
        max_target_count = max((len(v) for v in target_by_cls.values()), default=1)
        print(f"[RETRAIN] Completely retraining target categories: {sorted(affected_classes)}")
        for c_idx, items in target_by_cls.items():
            if not items:
                continue
            print(f"  + [{CIVIC_CATEGORIES[c_idx]}] {len(items)} total training images")
            if len(items) <= 50:
                newly_added_items.extend(items)
            # Balance target classes against each other while covering all images
            repeat_factor = max(1, round(max_target_count / len(items)))
            expanded = (items * repeat_factor)[:max(max_target_count, len(items))]
            retrain_samples.extend(expanded)
        for c_idx, items in replay_by_cls.items():
            if items:
                chosen_replay = rng.sample(items, min(20, len(items)))
                retrain_samples.extend(chosen_replay)
        rng.shuffle(retrain_samples)
        train_ds.samples = retrain_samples
        start_epoch = max(start_epoch, 2)
        print(f"[RETRAIN] Dataset size: {len(train_ds.samples)} samples (balanced targeted classes + continual replay).")
    elif incremental_new:
        seen_paths = set()
        replay_by_cls: Dict[int, List[tuple]] = {i: [] for i in range(len(CIVIC_CATEGORIES))}
        for path, c_idx in train_ds.samples:
            if path in seen_paths:
                continue
            seen_paths.add(path)
            fname = os.path.basename(path)
            if not fname.startswith("bootstrap_") and os.path.getmtime(path) > ckpt_mtime:
                newly_added_items.append((path, c_idx))
                affected_classes.add(CIVIC_CATEGORIES[c_idx])
            else:
                replay_by_cls[c_idx].append((path, c_idx))

        if not newly_added_items:
            print("[INCREMENTAL] No images newer than checkpoint found; refreshing exemplars only.")
            export_only = True
        else:
            print(f"[INCREMENTAL] Detected {len(newly_added_items)} newly added training images across {sorted(affected_classes)}:")
            for p, ci in newly_added_items:
                print(f"  + [{CIVIC_CATEGORIES[ci]}] {os.path.relpath(p, train_path)}")

            rng = random.Random(42)
            inc_samples: List[tuple] = []
            # Focus training heavily on new images (12x) + balanced continual replay (12/class) to prevent forgetting
            inc_samples.extend(newly_added_items * 12)
            for c_idx, items in replay_by_cls.items():
                if items:
                    chosen_replay = rng.sample(items, min(12, len(items)))
                    inc_samples.extend(chosen_replay)
            rng.shuffle(inc_samples)
            train_ds.samples = inc_samples
            start_epoch = max(start_epoch, 2)
            print(f"[INCREMENTAL] Continual replay dataset size: {len(train_ds.samples)} samples ({len(newly_added_items)} new x12 + replay).")

    train_loader = DataLoader(train_ds, batch_size=batch_size, shuffle=True, drop_last=False)
    val_loader = DataLoader(val_ds, batch_size=batch_size, shuffle=False)

    print(f"[DATASET] Loaded {len(train_ds)} training images and {len(val_ds)} validation images.")

    # Compute balanced class weights for loss function
    class_counts = [0] * len(CIVIC_CATEGORIES)
    for _, civic_idx in train_ds.samples:
        class_counts[civic_idx] += 1

    total_samples = sum(class_counts)
    num_classes = len(CIVIC_CATEGORIES)
    class_weights = []
    for c in class_counts:
        w = total_samples / (num_classes * max(c, 1))
        w = max(0.4, min(3.0, w))
        class_weights.append(w)

    weights_tensor = torch.tensor(class_weights, dtype=torch.float32).to(device)
    print(f"[CLASS BALANCING] Class sample distribution: {dict(zip(CIVIC_CATEGORIES, class_counts))}")
    print(f"[CLASS BALANCING] Computed loss weights: {[round(w, 2) for w in class_weights]}")

    # Instantiate model
    model = NavsariWasteNet(num_classes=len(CIVIC_CATEGORIES), pretrained=True)
    migrated_head = False
    if os.path.exists(output_weights):
        try:
            ckpt = torch.load(output_weights, map_location=device)
            m_state = model.state_dict()
            compatible = {k: v for k, v in ckpt.items() if k in m_state and v.shape == m_state[k].shape}
            # Migrate 13-class checkpoint -> 12-class model after removing index 3 ("Roadside Garbage")
            for head_key in ("classifier.6.weight", "classifier.6.bias"):
                if head_key in ckpt and head_key in m_state and ckpt[head_key].shape[0] == 13 and m_state[head_key].shape[0] == 12:
                    keep_indices = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                    compatible[head_key] = ckpt[head_key][keep_indices]
                    migrated_head = True
            model.load_state_dict(compatible, strict=False)
            if migrated_head:
                print(f"[MIGRATION] Migrated 13-class head -> 12-class head (removed Roadside Garbage index 3).")
            print(f"[PRETRAINED] Loaded {len(compatible)} compatible layer weights from existing checkpoint {output_weights}")
        except Exception as e:
            print(f"[PRETRAINED] Could not load prior checkpoint: {e}")
    model.to(device)

    # Freeze lower backbone layers for the first 2 epochs for ultra-fast warmup, then unfreeze top layers
    for param in model.features.parameters():
        param.requires_grad = False

    # Label smoothing cross entropy with class weighting prevents overconfidence and balances categories
    criterion = nn.CrossEntropyLoss(weight=weights_tensor, label_smoothing=0.05)
    optimizer = optim.AdamW(model.classifier.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=1e-6)

    best_val_loss = float("inf")
    best_val_acc = 0.0
    best_weights = None
    epochs_no_improve = 0

    os.makedirs(os.path.dirname(output_weights), exist_ok=True)

    print("\n[TRAINING START] Beginning training with Early Stopping & Cosine LR Schedule...")
    start_time = time.time()

    best_new_acc = 0.0
    if not export_only and start_epoch > 1 and os.path.exists(output_weights) and not target_retrain_indices and not migrated_head:
        model.eval()
        base_loss = 0.0
        base_correct = 0
        base_total = 0
        with torch.no_grad():
            for images, labels in val_loader:
                logits, _ = model(images.to(device))
                loss = criterion(logits, labels.to(device))
                base_loss += loss.item() * images.size(0)
                base_correct += (logits.argmax(dim=1).cpu() == labels).sum().item()
                base_total += images.size(0)
        best_val_loss = base_loss / max(base_total, 1)
        best_val_acc = (base_correct / max(base_total, 1)) * 100.0
        best_weights = copy.deepcopy(model.state_dict())
        print(f"[RESUME] Loaded baseline from Epoch {start_epoch - 1}: Val Loss {best_val_loss:.4f} (Acc: {best_val_acc:.1f}%)")
        if incremental_new and newly_added_items:
            new_ok = 0
            with torch.no_grad():
                for p, ci in newly_added_items:
                    im_prep = train_ds._cache.get(p)
                    if im_prep is None:
                        with open(p, "rb") as fp:
                            im_prep = preprocess_cv_image(ImageOps.exif_transpose(Image.open(fp)).convert("RGB"), target_size=(224, 224), use_clahe=True, use_median=True)
                            train_ds._cache[p] = im_prep
                    logits, _ = model(val_transforms(im_prep).unsqueeze(0).to(device))
                    if logits.argmax(dim=1).item() == ci:
                        new_ok += 1
            best_new_acc = (new_ok / len(newly_added_items)) * 100.0
            print(f"[RESUME] Baseline accuracy on {len(newly_added_items)} new images: {new_ok}/{len(newly_added_items)} ({best_new_acc:.1f}%)")

    if export_only:
        print("[EXPORT ONLY] Skipping training epochs; evaluating loaded checkpoint and refreshing prototypes...")
    else:
        for epoch in range(start_epoch, epochs + 1):
            # Unfreeze top 4 backbone blocks for domain fine-tuning from epoch >= 2
            if epoch >= 2 and not any(p.requires_grad for p in model.features[-4:].parameters()):
                print("[INFO] Unfreezing top 4 backbone blocks for domain fine-tuning...")
                for param in model.features[-4:].parameters():
                    param.requires_grad = True
                optimizer = optim.AdamW([
                    {"params": model.features[-4:].parameters(), "lr": lr * 0.25},
                    {"params": model.classifier.parameters(), "lr": lr * 0.8}
                ], weight_decay=1e-4)
                scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs - epoch + 1), eta_min=1e-6)

            # Train step
            model.train()
            train_loss = 0.0
            train_correct = 0
            total_train = 0

            for b_idx, (images, labels) in enumerate(train_loader):
                images = images.to(device)
                labels = labels.to(device)

                optimizer.zero_grad()
                logits, _ = model(images)
                loss = criterion(logits, labels)
                loss.backward()
                optimizer.step()

                train_loss += loss.item() * images.size(0)
                preds = logits.argmax(dim=1)
                train_correct += (preds == labels).sum().item()
                total_train += images.size(0)

                if (b_idx + 1) % 30 == 0 or (b_idx + 1) == len(train_loader):
                    batch_acc = (train_correct / max(total_train, 1)) * 100.0
                    print(f"  [Epoch {epoch:02d}] Batch {b_idx + 1:03d}/{len(train_loader):03d} - Loss: {loss.item():.4f} - Acc: {batch_acc:.1f}%")

            scheduler.step()

            # Validation step with per-class tracking
            model.eval()
            val_loss = 0.0
            val_correct = 0
            total_val = 0
            class_correct = [0] * len(CIVIC_CATEGORIES)
            class_total = [0] * len(CIVIC_CATEGORIES)

            with torch.no_grad():
                for images, labels in val_loader:
                    images = images.to(device)
                    labels = labels.to(device)

                    logits, _ = model(images)
                    loss = criterion(logits, labels)

                    val_loss += loss.item() * images.size(0)
                    preds = logits.argmax(dim=1)
                    val_correct += (preds == labels).sum().item()
                    total_val += images.size(0)
                    for p, y in zip(preds.tolist(), labels.tolist()):
                        class_total[y] += 1
                        if p == y:
                            class_correct[y] += 1

            epoch_train_loss = train_loss / max(total_train, 1)
            epoch_train_acc = (train_correct / max(total_train, 1)) * 100.0
            epoch_val_loss = val_loss / max(total_val, 1)
            epoch_val_acc = (val_correct / max(total_val, 1)) * 100.0

            new_acc_str = ""
            epoch_new_acc = best_new_acc
            if incremental_new and newly_added_items:
                new_ok = 0
                with torch.no_grad():
                    for p, ci in newly_added_items:
                        im_prep = train_ds._cache.get(p)
                        logits, _ = model(val_transforms(im_prep).unsqueeze(0).to(device))
                        if logits.argmax(dim=1).item() == ci:
                            new_ok += 1
                epoch_new_acc = (new_ok / len(newly_added_items)) * 100.0
                new_acc_str = f" | New: {new_ok}/{len(newly_added_items)} ({epoch_new_acc:.1f}%)"

            print(
                f"Epoch [{epoch:02d}/{epochs:02d}] "
                f"Train Loss: {epoch_train_loss:.4f} (Acc: {epoch_train_acc:.1f}%) | "
                f"Val Loss: {epoch_val_loss:.4f} (Acc: {epoch_val_acc:.1f}%){new_acc_str}"
            )

            # Save best checkpoint using combined validation accuracy, new-image accuracy, & loss criterion
            if incremental_new:
                is_better = (
                    (epoch_new_acc > best_new_acc and epoch_val_acc >= best_val_acc - 0.8)
                    or (epoch_new_acc >= best_new_acc and epoch_val_acc > best_val_acc)
                    or (epoch_new_acc == best_new_acc and abs(epoch_val_acc - best_val_acc) < 0.2 and epoch_val_loss < best_val_loss)
                )
            else:
                is_better = (epoch_val_acc > best_val_acc) or (abs(epoch_val_acc - best_val_acc) < 0.2 and epoch_val_loss < best_val_loss)
            if is_better or best_weights is None:
                best_val_loss = min(best_val_loss, epoch_val_loss) if not incremental_new else epoch_val_loss
                best_val_acc = max(best_val_acc, epoch_val_acc)
                best_new_acc = max(best_new_acc, epoch_new_acc)
                best_weights = copy.deepcopy(model.state_dict())
                epochs_no_improve = 0
                torch.save(best_weights, output_weights)
                print(f"  --> Saved new best checkpoint to {output_weights} (Val Acc: {epoch_val_acc:.1f}%)")
            else:
                epochs_no_improve += 1
                if epochs_no_improve >= patience:
                    print(f"[EARLY STOPPING] Validation stopped improving for {patience} epochs. Stopping early to prevent overfitting.")
                    break

        # Restore best weights
        if best_weights is not None:
            model.load_state_dict(best_weights)
            print("[RESTORE] Restored best model weights from checkpoint.")

    # Print final per-class validation report
    print("\n[EVALUATION] Final Per-Class Validation Accuracy:")
    model.eval()
    eval_correct = [0] * len(CIVIC_CATEGORIES)
    eval_total = [0] * len(CIVIC_CATEGORIES)
    with torch.no_grad():
        for images, labels in val_loader:
            logits, _ = model(images.to(device))
            preds = logits.argmax(dim=1).cpu().tolist()
            for p, y in zip(preds, labels.tolist()):
                eval_total[y] += 1
                if p == y:
                    eval_correct[y] += 1
    for i, cat in enumerate(CIVIC_CATEGORIES):
        if eval_total[i] > 0:
            acc = (eval_correct[i] / eval_total[i]) * 100.0
            print(f"  - {cat:32}: {eval_correct[i]:3d}/{eval_total[i]:3d} ({acc:5.1f}%)")
    overall_eval_acc = (sum(eval_correct) / max(sum(eval_total), 1)) * 100.0
    best_val_acc = max(best_val_acc, overall_eval_acc)
    print(f"  => Overall Validation Accuracy: {sum(eval_correct)}/{sum(eval_total)} ({overall_eval_acc:.1f}%)")

    # -----------------------------------------------------------------
    # 4. EXPORT INITIAL PROTOTYPE CENTROIDS & DIVERSE EXEMPLARS
    # -----------------------------------------------------------------
    print("\n[PROTOTYPES] Computing normalized class centroids and diverse sub-cluster exemplars...")
    model.eval()

    existing_prototypes = {}
    existing_samples = []
    if os.path.exists(output_prototypes):
        try:
            with open(output_prototypes, "r", encoding="utf-8") as f:
                old_data = json.load(f)
                existing_prototypes = old_data.get("prototypes", {})
                existing_samples = [
                    s for s in old_data.get("samples", [])
                    if s.get("source") != "train_exemplar" and s.get("category") in CIVIC_CATEGORIES
                ]
        except Exception:
            pass

    class_features: Dict[str, List[torch.Tensor]] = {c: [] for c in CIVIC_CATEGORIES}
    train_eval_ds = PreprocessedDataset(train_path, transform=val_transforms, is_training=False, shared_cache=train_ds._cache)

    if incremental_new and affected_classes and existing_prototypes and not target_retrain_indices and not migrated_head:
        # Fast targeted centroid update: recompute affected classes + val_loader, keep unaffected centroids
        affected_indices = {CIVIC_CATEGORIES.index(c) for c in affected_classes if c in CIVIC_CATEGORIES}
        train_eval_ds.samples = [
            (p, ci) for p, ci in train_eval_ds.samples if ci in affected_indices
        ]
        train_eval_loader = DataLoader(train_eval_ds, batch_size=batch_size, shuffle=False)
        with torch.no_grad():
            for loader in [val_loader, train_eval_loader]:
                for images, labels in loader:
                    images = images.to(device)
                    _, feats = model(images)
                    for feat, civic_idx in zip(feats, labels):
                        idx_val = civic_idx.item() if hasattr(civic_idx, "item") else int(civic_idx)
                        if 0 <= idx_val < len(CIVIC_CATEGORIES):
                            civic_cat = CIVIC_CATEGORIES[idx_val]
                            if civic_cat in affected_classes:
                                class_features[civic_cat].append(feat.cpu())
        prototypes = dict(existing_prototypes)
        for cat in affected_classes:
            feat_list = class_features.get(cat, [])
            if feat_list:
                stacked = torch.stack(feat_list)
                centroid = stacked.mean(dim=0)
                centroid = centroid / (centroid.norm(p=2) + 1e-6)
                prototypes[cat] = [round(float(x), 5) for x in centroid.tolist()]
    else:
        train_eval_loader = DataLoader(train_eval_ds, batch_size=batch_size, shuffle=False)
        with torch.no_grad():
            for loader in [val_loader, train_eval_loader]:
                for images, labels in loader:
                    images = images.to(device)
                    _, feats = model(images)
                    for feat, civic_idx in zip(feats, labels):
                        idx_val = civic_idx.item() if hasattr(civic_idx, "item") else int(civic_idx)
                        if 0 <= idx_val < len(CIVIC_CATEGORIES):
                            civic_cat = CIVIC_CATEGORIES[idx_val]
                            class_features[civic_cat].append(feat.cpu())

        prototypes = {}
        for cat, feat_list in class_features.items():
            if feat_list:
                stacked = torch.stack(feat_list)
                centroid = stacked.mean(dim=0)
                centroid = centroid / (centroid.norm(p=2) + 1e-6)
                prototypes[cat] = [round(float(x), 5) for x in centroid.tolist()]

    # Export clean, orientation-corrected exemplar vectors specifically for subfolders
    exemplar_targets = [
        ("Invalid_Categories/Surroundings", "Clean / Not Garbage", 15),
        ("Invalid_Categories/Floor", "Clean / Not Garbage", 20),
        ("Invalid_Categories/Non_Overflowed_Dustbin", "Non-Overflowed Dustbin", 20),
        ("Invalid_Categories/Clean_Not_Garbage", "Clean / Not Garbage", 12),
        ("Potholes_Degraded_Road", "Potholes / Degraded Road", 20),
        ("Open_Garbage_Dumping", "Open Garbage Dumping", 15),
        ("Overflowing_Dustbin", "Overflowing Dustbin", 10),
        ("Littering", "Littering", 25),
        ("Drainage_Waste_Accumulation", "Drainage / Waste Accumulation", 10),
        ("Fallen_Tree_Blockage", "Fallen Tree / Blockage", 10),
        ("Railing_Parapet_Damaged", "Railing / Parapet Damaged", 10),
    ]
    valid_exts = (".jpg", ".jpeg", ".png", ".webp", ".bmp")
    exported_exemplars = []
    seen_exemplar_paths = set()
    with torch.no_grad():
        # Always include ALL newly added images as exemplars first
        for p, c_idx in newly_added_items:
            if p in seen_exemplar_paths:
                continue
            seen_exemplar_paths.add(p)
            try:
                with open(p, "rb") as fp:
                    im = ImageOps.exif_transpose(Image.open(fp)).convert("RGB")
                im_prep = preprocess_cv_image(im, target_size=(224, 224), use_clahe=True, use_median=True)
                t_in = val_transforms(im_prep).unsqueeze(0).to(device)
                _, feat = model(t_in)
                vec = [round(float(x), 5) for x in feat[0].cpu().tolist()]
                exported_exemplars.append({
                    "category": CIVIC_CATEGORIES[c_idx],
                    "vector": vec,
                    "description": f"Newly trained exemplar: {os.path.basename(p)}",
                    "source": "train_exemplar",
                    "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                })
            except Exception:
                continue

        for rel_folder, cat_label, max_k in exemplar_targets:
            folder_path = os.path.join(train_path, rel_folder)
            if not os.path.isdir(folder_path):
                continue
            files = sorted([f for f in os.listdir(folder_path) if f.lower().endswith(valid_exts) and not f.startswith((".", "bootstrap_"))])
            if not files:
                continue
            step = max(1, len(files) // max_k)
            chosen = files[::step][:max_k]
            for fname in chosen:
                fpath = os.path.join(folder_path, fname)
                if fpath in seen_exemplar_paths:
                    continue
                seen_exemplar_paths.add(fpath)
                try:
                    with open(fpath, "rb") as fp:
                        im = ImageOps.exif_transpose(Image.open(fp)).convert("RGB")
                    im_prep = preprocess_cv_image(im, target_size=(224, 224), use_clahe=True, use_median=True)
                    t_in = val_transforms(im_prep).unsqueeze(0).to(device)
                    _, feat = model(t_in)
                    vec = [round(float(x), 5) for x in feat[0].cpu().tolist()]
                    exported_exemplars.append({
                        "category": cat_label,
                        "vector": vec,
                        "description": f"Trained exemplar from {rel_folder}/{fname}",
                        "source": "train_exemplar",
                        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                    })
                except Exception:
                    continue

    all_samples = (existing_samples + exported_exemplars)[-500:]

    os.makedirs(os.path.dirname(output_prototypes), exist_ok=True)
    with open(output_prototypes, "w", encoding="utf-8") as f:
        json.dump({
            "prototypes": prototypes,
            "samples": all_samples,
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        }, f, indent=2)

    elapsed = time.time() - start_time
    print("=" * 70)
    print(f"  TRAINING COMPLETED IN {elapsed:.1f}s (Best Val Acc: {best_val_acc:.1f}%)")
    print(f"  Model Weights Saved: {output_weights}")
    print(f"  Continual Prototypes Exported: {output_prototypes} ({len(all_samples)} exemplars)")
    print("=" * 70)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train Navsari Waste Classifier")
    parser.add_argument("--data_dir", type=str, default="data", help="Path to data directory")
    parser.add_argument("--epochs", type=int, default=8, help="Number of epochs")
    parser.add_argument("--batch_size", type=int, default=16, help="Batch size")
    parser.add_argument("--lr", type=float, default=0.0003, help="Learning rate")
    parser.add_argument("--patience", type=int, default=3, help="Early stopping patience")
    parser.add_argument("--start_epoch", type=int, default=1, help="Resume training from specific epoch number")
    parser.add_argument("--export_only", action="store_true", help="Skip training and only evaluate + export prototypes")
    parser.add_argument("--incremental_new", action="store_true", help="Train only newly added images + balanced replay")
    parser.add_argument("--retrain_categories", nargs="*", default=None, help="Specific category names to retrain completely with replay")
    parser.add_argument("--output", type=str, default="weights/waste_efficientnet_navsari.pt", help="Output model path")
    args = parser.parse_args()

    train_waste_model(
        data_dir=args.data_dir,
        output_weights=args.output,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        patience=args.patience,
        start_epoch=args.start_epoch,
        export_only=args.export_only,
        incremental_new=args.incremental_new,
        retrain_categories=args.retrain_categories
    )

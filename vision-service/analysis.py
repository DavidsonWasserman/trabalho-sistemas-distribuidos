import subprocess
from io import BytesIO
from pathlib import Path
from typing import TypedDict

from PIL import Image, ImageOps


OCR_CROP_MARGIN = 0.10
INTEREST_CLASSES = {"cup", "vase", "potted plant"}
MODEL_PATH = Path(__file__).with_name("models") / "yolov8s.pt"


class Detection(TypedDict):
    className: str
    confidence: float
    bbox: list[float]


class YoloDetector:
    def __init__(self, model_path: Path = MODEL_PATH) -> None:
        from ultralytics import YOLO

        if not model_path.is_file():
            raise FileNotFoundError(f"Pesos do YOLOv8 ausentes em {model_path}")
        self.model = YOLO(model_path, task="detect")
        self.class_ids = [
            class_id
            for class_id, name in self.model.names.items()
            if name in INTEREST_CLASSES
        ]
        if len(self.class_ids) != len(INTEREST_CLASSES):
            raise ValueError("O modelo YOLOv8 precisa ter as três classes de interesse.")

    def __call__(self, image: Image.Image) -> list[Detection]:
        (result,) = self.model.predict(
            image, device="cpu", classes=self.class_ids, conf=0.30, verbose=False
        )
        return [
            Detection(
                className=result.names[int(box.cls.item())],
                confidence=box.conf.item(),
                bbox=box.xyxy[0].tolist(),
            )
            for box in result.boxes
        ]


def read_text(image: Image.Image) -> str:
    with BytesIO() as image_buffer:
        image.save(image_buffer, format="PNG")
        result = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", "por+eng"],
            input=image_buffer.getvalue(),
            capture_output=True,
            check=True,
            timeout=30,
        )
    return result.stdout.decode("utf-8").strip()


def crop_for_ocr(image: Image.Image, bbox: list[float]) -> Image.Image:
    """Recorta o bbox com margem de 10% em cada lado, limitada às bordas, em tons de cinza."""
    x1, y1, x2, y2 = bbox
    margin_x = (x2 - x1) * OCR_CROP_MARGIN
    margin_y = (y2 - y1) * OCR_CROP_MARGIN
    box = (
        max(0, int(x1 - margin_x)),
        max(0, int(y1 - margin_y)),
        min(image.width, int(x2 + margin_x + 1)),
        min(image.height, int(y2 + margin_y + 1)),
    )
    return ImageOps.grayscale(image.crop(box))

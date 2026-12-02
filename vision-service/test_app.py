import unittest
from io import BytesIO
from unittest.mock import Mock

from PIL import Image

from analysis import crop_for_ocr
from app import create_app


CUP = {"className": "cup", "confidence": 0.9, "bbox": [1, 2, 20, 30]}
VASE = {"className": "vase", "confidence": 0.8, "bbox": [20, 0, 35, 30]}
PLANT = {"className": "potted plant", "confidence": 0.7, "bbox": [0, 0, 12, 20]}


def jpeg_payload() -> bytes:
    with Image.new("RGB", (32, 48)) as image, BytesIO() as buffer:
        exif = image.getexif()
        exif[274] = 6  # Rotação de 90 graus no sentido horário.
        image.save(buffer, format="JPEG", exif=exif)
        return buffer.getvalue()


class AnalysisRouteTest(unittest.TestCase):
    def setUp(self):
        self.detect = Mock(return_value=[])
        self.ocr = Mock(return_value="")
        self.client = create_app(self.detect, self.ocr).test_client()
        self.jpeg = jpeg_payload()

    def analyze(self):
        return self.client.post("/analyze", data=self.jpeg, content_type="image/jpeg")

    def test_no_object_skips_ocr(self):
        response = self.analyze()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {"yoloResult": [], "tesseractResult": None})
        self.detect.assert_called_once()
        self.ocr.assert_not_called()

    def test_object_without_text_returns_empty_string(self):
        self.detect.return_value = [CUP]
        response = self.analyze()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json, {"yoloResult": [CUP], "tesseractResult": {"text": ""}}
        )
        self.ocr.assert_called_once()

    def test_ocr_runs_on_a_grayscale_crop_of_each_object_and_joins_the_texts(self):
        crops = []

        def recognize(image):
            crops.append((image.mode, image.size))
            return {0: "Amostra 42", 1: "", 2: "Horta"}[len(crops) - 1]

        self.detect.return_value = [CUP, VASE, PLANT]
        self.ocr.side_effect = recognize
        response = self.analyze()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json,
            {
                "yoloResult": [CUP, VASE, PLANT],
                "tesseractResult": {"text": "Amostra 42\nHorta"},
            },
        )
        self.assertEqual(self.ocr.call_count, 3)
        self.assertTrue(all(mode == "L" for mode, _ in crops))
        self.assertEqual(crops[0][1], (22, 32))  # CUP (1,2,20,30) sobre foto 48x32

    def test_crop_margin_is_ten_percent_and_clamped_to_the_borders(self):
        with Image.new("RGB", (200, 100)) as image:
            with crop_for_ocr(image, [50, 20, 150, 60]) as crop:
                self.assertEqual(crop.size, (121, 49))  # 100x40 + 10% por lado
                self.assertEqual(crop.mode, "L")
            with crop_for_ocr(image, [-5, -5, 300, 120]) as crop:
                self.assertEqual(crop.size, (200, 100))

    def test_rejects_unsupported_content_type(self):
        response = self.client.post("/analyze", data=self.jpeg, content_type="image/png")

        self.assertEqual(response.status_code, 415)
        self.detect.assert_not_called()
        self.ocr.assert_not_called()

    def test_rejects_invalid_jpeg(self):
        response = self.client.post(
            "/analyze", data=self.jpeg[:-40], content_type="image/jpeg"
        )

        self.assertEqual(response.status_code, 400)
        self.detect.assert_not_called()
        self.ocr.assert_not_called()

    def test_ocr_failure_returns_an_error(self):
        self.detect.return_value = [CUP]
        self.ocr.side_effect = RuntimeError("OCR indisponível")
        with self.assertLogs(level="ERROR"):
            response = self.analyze()

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json, {"error": "Falha ao analisar a foto."})

    def test_inference_failure_returns_an_error_and_skips_ocr(self):
        self.detect.side_effect = RuntimeError("Inferência indisponível")
        with self.assertLogs(level="ERROR"):
            response = self.analyze()

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json, {"error": "Falha ao analisar a foto."})
        self.ocr.assert_not_called()

    def test_health(self):
        self.assertEqual(self.client.get("/health").json, {"status": "ok"})


if __name__ == "__main__":
    unittest.main()

import argparse
from pathlib import Path

from pdf2image import convert_from_path
from tqdm import tqdm


def save_pdf_as_images(pdf_path, output_dir, quality):
    pdf_path = Path(pdf_path)
    output_dir = Path(output_dir)

    # Extract the PDF file name without extension
    pdf_name = pdf_path.stem

    # Create a directory for the output images
    image_dir = output_dir / pdf_name
    image_dir.mkdir(parents=True, exist_ok=True)

    # Convert PDF to a list of images
    images = convert_from_path(str(pdf_path))

    # Save each page as an image
    for i, image in tqdm(enumerate(images), total=len(images)):
        image_path = image_dir / f"{i+1}.jpg"
        image.save(str(image_path), "JPEG", quality=quality)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Convert PDF to images.")
    parser.add_argument("pdf_path", type=str, help="Path to the PDF file.")
    parser.add_argument(
        "output_dir", type=str, help="Directory to save the output images."
    )
    parser.add_argument(
        "--quality", type=int, default=200, help="Quality of the output images."
    )
    args = parser.parse_args()

    save_pdf_as_images(args.pdf_path, args.output_dir, args.quality)

# Example usage:
# python pdf2images.py 'path/to/your/file.pdf' 'path/to/output/directory'

# FastAPI test handlers implementation
import os
import sys

# Add the generated directory to the Python path so imports work
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'generated'))

async def add_handler(a: int, b: int) -> dict:
    return {"result": a + b}

async def hello_handler(name: str) -> dict:
    return {"msg": f"hello {name}"}

# Export handlers for the generated FastAPI app
HANDLERS = {
    "add": add_handler,
    "hello": hello_handler,
}
"""Print the OpenAPI schema, from which the TypeScript client is generated."""

import json

from app.main import app

if __name__ == "__main__":
    print(json.dumps(app.openapi(), indent=2, ensure_ascii=False))

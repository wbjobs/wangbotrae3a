import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

print("=" * 60)
print("Verifying Project Setup")
print("=" * 60)

modules = [
    "core.renderer.brdf",
    "core.renderer.renderer",
    "core.encoder.material_encoder",
    "core.optimizer.inverse_optimizer",
    "backend.config",
    "backend.models",
    "backend.export",
]

errors = []
for module in modules:
    try:
        __import__(module)
        print(f"✓ {module}")
    except Exception as e:
        print(f"✗ {module}: {e}")
        errors.append((module, str(e)))

print("\n" + "=" * 60)

if errors:
    print(f"\nFound {len(errors)} errors:")
    for module, error in errors:
        print(f"  - {module}: {error}")
else:
    print("\nAll modules imported successfully!")

print("\nProject structure:")
for root, dirs, files in os.walk(".", topdown=True):
    dirs[:] = [d for d in dirs if not d.startswith('.') and d not in ['__pycache__', 'node_modules']]
    level = root.replace(os.sep, '/').count('/')
    indent = '  ' * level
    print(f"{indent}{os.path.basename(root)}/")
    subindent = '  ' * (level + 1)
    for file in files:
        if not file.startswith('.'):
            print(f"{subindent}{file}")

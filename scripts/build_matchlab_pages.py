#!/usr/bin/env python3
"""Conserver le site gh-pages existant et y ajouter MatchLab, sans changer de branche."""
import argparse
import shutil
import tarfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]


def build(archive: Path, destination: Path, app: Path = ROOT / 'matchlab'):
    if destination.exists() and any(destination.iterdir()):
        raise ValueError('Le dossier de sortie doit être vide pour éviter de conserver des fichiers périmés.')
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, 'r:gz') as bundle:
        for member in bundle.getmembers():
            parts = PurePosixPath(member.name).parts
            if not parts or PurePosixPath(member.name).is_absolute() or '..' in parts:
                raise ValueError('Chemin non autorisé dans l’archive du site.')
            # L’archive GitHub a un répertoire racine propriétaire-dépôt-sha.
            relative = parts[1:]
            if not relative or any(p.startswith('.') for p in relative):
                continue
            if not (member.isfile() or member.isdir()):
                raise ValueError('Liens et fichiers spéciaux interdits dans le site publié.')
            target = destination.joinpath(*relative)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.extractfile(member) as source, target.open('wb') as output:
                    shutil.copyfileobj(source, output)
    if not (destination / 'index.html').is_file():
        raise ValueError('La page d’accueil existante manque : publication annulée.')
    # Copie explicite de fichiers publics seulement : ni clé, ni cache, ni backend.
    output_app = destination / 'matchlab'
    if output_app.exists():
        shutil.rmtree(output_app)
    output_app.mkdir()
    for name in ('index.html', 'app.mjs', 'model.mjs', 'stats.mjs', 'style.css', 'icon.svg', 'manifest.webmanifest'):
        shutil.copyfile(app / name, output_app / name)
    (output_app / 'data').mkdir()
    shutil.copyfile(app / 'data' / 'demo.json', output_app / 'data' / 'demo.json')
    (destination / '.nojekyll').touch()
    return output_app


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('destination', type=Path)
    options = parser.parse_args()
    path = build(options.archive, options.destination)
    print(f'Site existant préservé ; MatchLab ajouté dans {path}')

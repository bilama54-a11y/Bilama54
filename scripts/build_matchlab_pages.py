#!/usr/bin/env python3
"""Conserver le site gh-pages existant et y ajouter MatchLab, sans changer de branche."""
import argparse
import json
import shutil
import tarfile
from pathlib import Path, PurePosixPath
if __package__:
    from .update_matchlab_goals import public_snapshot
else:
    from update_matchlab_goals import public_snapshot

ROOT = Path(__file__).resolve().parents[1]


def public_free(data):
    """Liste blanche : exclure le cache interne et tout champ privé inattendu."""
    if data.get('schemaVersion') != 1 or data.get('mode') != 'free' or not isinstance(data.get('fixtures'), list):
        raise ValueError('Instantané gratuit invalide : publication annulée.')
    allowed = ('schemaVersion', 'mode', 'status', 'updatedAt', 'source', 'sources', 'message',
               'warnings', 'configuredFootballData')
    output = {k: data[k] for k in allowed if k in data}
    metadata = ('id', 'name', 'season', 'sourceId', 'collectedAt', 'status', 'matchesInSeason', 'invalidRows', 'latestResultAt')
    output['leagues'] = [{k: row[k] for k in metadata if k in row} for row in data.get('leagues', [])]
    fixture_keys = ('id', 'date', 'homeId', 'awayId', 'home', 'away', 'score', 'status', 'leagueId',
                    'league', 'simulated', 'collectedAt', 'sourceId', 'source', 'stats', 'statsBasis', 'history', 'dataIssues')
    output['fixtures'] = []
    for row in data['fixtures']:
        if row.get('simulated') is not False or row.get('sourceId') not in ('openligadb', 'football-data.org'):
            raise ValueError('Une simulation ne peut pas être publiée comme un match réel.')
        output['fixtures'].append({k: row[k] for k in fixture_keys if k in row})
    return output


def build(archive: Path, destination: Path, app: Path = ROOT / 'matchlab', free_data=None, goals_data=None):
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
    for name in ('index.html', 'app.mjs', 'model.mjs', 'stats.mjs', 'style.css', 'icon.svg', 'manifest.webmanifest', 'free-data.mjs', 'local-data.mjs', 'similarity.html', 'similarity.mjs', 'similarity-ui.mjs', 'similarity.css'):
        shutil.copyfile(app / name, output_app / name)
    (output_app / 'data').mkdir()
    shutil.copyfile(app / 'data' / 'demo.json', output_app / 'data' / 'demo.json')
    payload = public_free(json.loads(Path(free_data or app / 'data' / 'free.json').read_text(encoding='utf-8')))
    (output_app / 'data' / 'free.json').write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    goals = public_snapshot(json.loads(Path(goals_data or app / 'data' / 'goals.json').read_text(encoding='utf-8')))
    (output_app / 'data' / 'goals.json').write_text(json.dumps(goals, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    (destination / '.nojekyll').touch()
    return output_app


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--free-data', type=Path, help='Instantané collecté, sans clé API')
    parser.add_argument('--goals-data', type=Path, help='Classements et calendrier attaque–défense')
    options = parser.parse_args()
    path = build(options.archive, options.destination, free_data=options.free_data, goals_data=options.goals_data)
    print(f'Site existant préservé ; MatchLab ajouté dans {path}')

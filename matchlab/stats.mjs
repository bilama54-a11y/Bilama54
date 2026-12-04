// null signifie non disponible, jamais zéro par défaut.
export const groups = [
 ['Essentiel', [['possession','Possession de balle','%'],['xg','Buts attendus (xG)'],['shots','Nombre de tirs'],['onTarget','Tirs cadrés'],['boxTouches','Ballons touchés dans la surface adverse'],['bigChances','Grosses occasions'],['bigMissed','Grosses occasions manquées'],['passesAccurate','Passes réussies'],['fouls','Fautes'],['offsides','Hors-jeu'],['corners','Corners']]],
 ['Tirs', [['shots','Nombre de tirs'],['offTarget','Tirs hors cadre'],['onTarget','Tirs cadrés'],['blockedShots','Tirs bloqués'],['woodwork','Tirs sur les montants'],['insideBox','Tirs dans la surface'],['outsideBox','Tirs en dehors de la surface']]],
 ['Buts attendus', [['xg','Buts attendus (xG)'],['xgOpen','xG action de jeu'],['xgSet','xG coup de pied arrêté'],['xgPenalty','xG pénalty'],['xgot','xG cadrés (xGOT)']]],
 ['Passes', [['passes','Total de passes'],['passesAccurate','Passes réussies'],['ownHalf','Propre moitié'],['oppHalf','Moitié adverse'],['longBalls','Passes longues réussies'],['crosses','Centres réussis'],['throwIns','Rentrées de touche'],['boxTouches','Ballons touchés dans la surface adverse']]],
 ['Défense', [['tackles','Tacles'],['interceptions','Interceptions'],['blocks','Blocages'],['clearances','Dégagements'],['saves','Arrêts du gardien']]],
 ['Duels', [['duels','Duels remportés'],['groundDuels','Duels au sol remportés'],['aerialDuels','Duels aériens remportés'],['dribbles','Dribbles réussis']]],
 ['Discipline', [['yellowCards','Cartons jaunes'],['redCards','Cartons rouges']]]
];

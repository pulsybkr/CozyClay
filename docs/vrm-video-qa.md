# Vérification des animations VRM dans Video Studio

Compiler les plans avec le Studio, puis remplacer les silhouettes par les VRM du casting. Relancer `video_check_shots` pour chaque décor après le remplacement. Le rendu refait également le contrôle sur les plans à recalculer et renvoie les avertissements dans `warnings` et les mesures dans `poseFindings`. Le contrôle reste consultatif.

## Lire une alerte

Les indices commencent à zéro dans la scène. `worstFrame` donne l’image où l’écart est maximal. `frameIndices` donne toutes les images concernées dans le plan, sauf les images où le personnage est masqué. Les distances sont en mètres dans les données brutes et en centimètres dans les messages.

| Code | Seuil | Vérification conseillée |
| --- | --- | --- |
| `unreachable` | 2 cm | Vérifier la distance entre le personnage et sa cible. |
| `gap` | 1,5 cm | Vérifier la prise et la taille de l’objet. |
| `penetration` | 8 mm | Examiner le contact des doigts et la géométrie des pièces. |
| `finger_jump` | 35° entre deux images | Lire le passage au ralenti, y compris les poses de main explicites. |
| `under_floor` | 2 cm | Vérifier le niveau du sol et le placement de l’acteur. |
| `floating` | 3 cm | Vérifier les appuis du personnage debout. |

Le contrôle utilise le squelette adapté et les volumes de collision. Un vêtement, les cheveux ou le maillage visible de la main peuvent dépasser ces volumes. Contrôler visuellement les gros plans et les échanges entre deux personnages.

## Compatibilité des prises

Les clips existants restent lisibles. Recompiler les anciens plans pour enregistrer les prises détaillées et les gestes vers le visage. Un simple changement de VRM suffit ensuite pour recalculer la portée et les appuis. La version 8 du cache déclenche un nouveau rendu des plans produits avec la version précédente.

Les gestes vers le visage se déclenchent sur une élévation soutenue à une main. Le nom de l’objet et sa trajectoire comptent. Par exemple, `mug` monte vers les lèvres, `telephone` vers le côté de la tête et `pomme` vers la bouche. La position de l’oreille est estimée. Les prises et postures explicites gardent la priorité sur les ajustements automatiques correspondants.

"""Build the bundled Delhi map. See README for source and dependencies."""
import math
import sys
from pathlib import Path
from collections import defaultdict
import json
import osmium
from shapely import wkb, box, get_parts, LineString

west, south, east, north = 77.09, 28.54, 77.35, 28.73
window = box(west, south, east, north)
centre = box(77.148, 28.59, 77.29, 28.68)
layers = defaultdict(list)
factory = osmium.geom.WKBFactory()


def mercator(lat):
    return math.degrees(math.asinh(math.tan(math.radians(lat))))


def add(key, geometry, epsilon):
    if not geometry.intersects(window):
        return
    clipped = geometry.intersection(window).simplify(epsilon)
    for part in get_parts(clipped):
        closed = part.geom_type == 'Polygon'
        if closed:
            part = part.exterior
        elif part.geom_type not in ('LineString', 'LinearRing'):
            continue
        path = ''
        for lon, lat in part.coords:
            x = round((lon - west) * 10000)
            y = round((mercator(north) - mercator(lat)) * 10000)
            if not path:
                path = f'M{x} {y}l'
            elif (x, y) != (px, py):
                path += f'{x-px} {y-py} '
            px, py = x, y
        if path and not path.endswith('l'):
            layers[key].append(path.strip() + ('Z' if closed else ''))


class Delhi(osmium.SimpleHandler):
    def way(self, w):
        road = w.tags.get('highway', '')
        if road in ('motorway', 'trunk', 'primary', 'secondary'):
            key = 'main'
        elif road in ('tertiary', 'primary_link', 'secondary_link', 'trunk_link'):
            key = 'road'
        elif road in ('residential', 'unclassified'):
            key = 'lane'
        elif w.tags.get('railway') == 'rail':
            key = 'rail'
        elif w.tags.get('waterway') == 'river':
            key = 'river'
        else:
            return
        if not w.nodes or not w.nodes[0].location.valid():
            return
        if not west-.02 < w.nodes[0].lon < east+.02 or not south-.02 < w.nodes[0].lat < north+.02:
            return
        points = [(p.lon, p.lat) for p in w.nodes if p.location.valid()]
        if len(points) < 2:
            return
        line = LineString(points)
        if key == 'lane' and (line.length < .0025 or not centre.intersects(line)):
            return
        if key == 'rail' and w.tags.get('service'):
            return
        add(key, line, .00015 if key == 'lane' else .00009)

    def area(self, a):
        if a.tags.get('natural') == 'water' or a.tags.get('waterway') == 'riverbank':
            key = 'water'
        elif (a.tags.get('leisure') in ('park', 'garden', 'golf_course', 'nature_reserve')
              or a.tags.get('natural') in ('scrub', 'wood', 'grassland')
              or a.tags.get('landuse') in ('forest', 'grass', 'recreation_ground')):
            key = 'park'
        else:
            return
        shape = wkb.loads(factory.create_multipolygon(a), hex=True)
        if shape.area >= (.000002 if key == 'water' else .000005):
            add(key, shape, .00016)


Delhi().apply_file(sys.argv[1], locations=True)
data = dict(bounds=[[south, west], [north, east]],
            height=round((mercator(north) - mercator(south)) * 10000),
            width=round((east-west) * 10000))
for key, paths in sorted(layers.items()):
    data[key] = ''.join(sorted(paths)).replace(' -', '-')
    print(key, len(data[key]))
Path('delhi.json').write_text(json.dumps(data, indent=2)+'\n')

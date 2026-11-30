"""Extract individual roof proposals in normalised image coordinates."""
import json
import sys
from pathlib import Path

assets = Path(__file__).resolve().parents[1] / ".local" / "roof"
sys.path.insert(0, str(assets / "runtime"))
import cv2 as cv
import numpy as np
import onnxruntime as ort


def predict(photo, session):
    rgb = cv.cvtColor(photo, cv.COLOR_BGR2RGB)
    rgb = cv.copyMakeBorder(rgb, 64, 64, 64, 64, cv.BORDER_REFLECT_101)
    normalized = (rgb.astype(np.float32) / 255 - np.float32([.4297, .4002, .3433])) / np.float32([.2056, .1674, .1599])
    n = len(rgb)
    logits = np.zeros((n, n), np.float32)
    weights = np.zeros_like(logits)
    kernel = np.outer(np.hanning(258)[1:-1], np.hanning(258)[1:-1]).astype(np.float32)
    starts = sorted(set([*range(0, n-255, 176), n-256]))
    for y in starts:
        for x in starts:
            tile = np.ascontiguousarray(normalized[y:y+256, x:x+256].transpose(2, 0, 1)[None])
            logits[y:y+256, x:x+256] += session.run(None, {"image": tile})[0][0, 0] * kernel
            weights[y:y+256, x:x+256] += kernel
    return (logits[64:-64,64:-64] / weights[64:-64,64:-64] > 0).astype(np.uint8)


def orthogonal(contour):
    # Align to the roof's axes, then fit runs of occupied rectangular cells.
    center, sides, angle = cv.minAreaRect(contour)
    if min(sides) < 5:
        return None
    matrix = cv.getRotationMatrix2D(center, angle, 1)
    aligned = cv.transform(contour.astype(np.float32), matrix)
    x, y, w, h = cv.boundingRect(aligned)
    mask = np.zeros((h, w), np.uint8)
    cv.fillPoly(mask, [np.int32(np.rint(aligned - [x, y]))], 1)
    if mask.mean() > .84:
        corners = np.array([[0, 0], [w-1, 0], [w-1, h-1], [0, h-1]])
    else:
        # Only round a roof when its observed boundary closely fits an ellipse.
        if len(contour) >= 8:
            ellipse = cv.fitEllipse(contour)
            test = np.zeros_like(mask)
            ec = cv.transform(np.float32([[ellipse[0]]]), matrix)[0, 0] - [x, y]
            cv.ellipse(test, (tuple(ec), ellipse[1], ellipse[2]-angle), 1, -1)
            if np.count_nonzero(test & mask) / np.count_nonzero(test | mask) > .94:
                return ("ellipse", ellipse)
        cell = max(4, min(12, int(round(min(w, h) / 4))))
        nx, ny = max(2, round(w/cell)), max(2, round(h/cell))
        grid = cv.resize(mask.astype(np.float32), (nx, ny), interpolation=cv.INTER_AREA) >= .54
        # Trace the outside of occupied grid cells on lattice vertices.
        edges = set()
        for j, i in np.argwhere(grid):
            vertices = [(i,j),(i+1,j),(i+1,j+1),(i,j+1)]
            for a, b in zip(vertices, vertices[1:]+vertices[:1]):
                if (b,a) in edges: edges.remove((b,a))
                else: edges.add((a,b))
        links = dict(edges)
        if not edges or len(links) != len(edges):
            return None
        start = min(links)
        outline, p = [], start
        while p in links:
            outline.append(p)
            p = links.pop(p)
        if p != start or links:
            return None
        corners = []
        for i, b in enumerate(outline):
            a, c = outline[i-1], outline[(i+1) % len(outline)]
            if a[0] != c[0] and a[1] != c[1]:
                corners.append(b)
        corners = np.array(corners) * [(w-1)/nx,(h-1)/ny]
    if len(corners) < 4:
        return None
    pts = cv.transform(np.float32([corners+[x,y]]),cv.invertAffineTransform(matrix))[0]
    return ("polygon", pts)


def roofs(photo, mask):
    gray = cv.cvtColor(photo, cv.COLOR_BGR2GRAY)
    result = []
    for raw in cv.findContours(mask,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0]:
        if cv.contourArea(raw) < 55: continue
        x,y,w,h = cv.boundingRect(raw)
        if min(x,y) < 2 or x+w >= len(mask)-1 or y+h >= len(mask)-1: continue
        chip = np.zeros((h,w),np.uint8)
        cv.fillPoly(chip,[raw-[x,y]],1)
        light = gray[y:y+h,x:x+w]
        b,g,r = photo[y:y+h,x:x+w].astype(np.int16).transpose(2,0,1)
        shade = max(24, np.percentile(light[chip>0],75)*.55)
        lit = np.uint8((light >= shade) & ((g-r < 12) | (g-b < 8))) & chip
        lit = cv.morphologyEx(lit,cv.MORPH_CLOSE,np.ones((3,3),np.uint8)) & chip
        for c in cv.findContours(lit,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0]:
            if cv.contourArea(c) < max(50,cv.contourArea(raw)*.10): continue
            fit = orthogonal(c + np.int32([x,y]))
            if fit is None: continue
            kind, shape = fit
            curves = []
            if kind == "ellipse":
                (cx,cy),(a,b),deg = shape
                t = np.radians(deg)
                axes = np.array([[a*np.cos(t),a*np.sin(t)],[-b*np.sin(t),b*np.cos(t)]])/2
                def at(phi): return (np.array([np.cos(phi),np.sin(phi)]) @ axes)+[cx,cy]
                def tangent(phi): return np.array([-np.sin(phi),np.cos(phi)]) @ axes
                ts = np.linspace(0,2*np.pi,33)
                shape = np.array([at(t) for t in ts[:-1]])
                for i in range(0,32,8):
                    controls = [at(ts[i])+.55228475*tangent(ts[i]),at(ts[i+8])-.55228475*tangent(ts[i+8])]
                    curves.append(dict(start=i,end=i+8,controls=(np.array(controls)/len(photo)).tolist()))
            result.append(dict(ring=(shape/len(photo)).tolist(),curves=curves))
    return result


if __name__ == "__main__":
    photo = cv.imdecode(np.frombuffer(sys.stdin.buffer.read(),np.uint8),cv.IMREAD_COLOR)
    if photo is None or photo.shape[:2] != (1024,1024):
        raise ValueError("Expected a square satellite chip")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(assets/"model.onnx"),options,providers=["CPUExecutionProvider"])
    photo = cv.resize(photo,(704,704),interpolation=cv.INTER_AREA)
    mask = cv.morphologyEx(predict(photo,session),cv.MORPH_OPEN,cv.getStructuringElement(cv.MORPH_ELLIPSE,(3,3)))
    print(json.dumps(roofs(photo,mask),separators=(",",":")))

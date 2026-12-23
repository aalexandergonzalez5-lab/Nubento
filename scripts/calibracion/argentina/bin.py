import numpy as np,json,os
for f in os.listdir('x'):
    i=f[:-4]
    if os.path.exists(f'b/{i}.json'):continue
    try:d=np.load('x/'+f);d['fl']
    except Exception:continue
    y,x=int(d['y0']),int(d['x0']);o=np.zeros((4,1520,1160),'u1')
    for k in range(4):a=d[f'ir{k}'];o[k,y:y+a.shape[0],x:x+a.shape[1]]=a
    o.tofile(f'b/{i}.ir');d['fl'].astype('<f8').tofile(f'b/{i}.fl');json.dump([float(t) for t in d['ts']],open(f'b/{i}.json','w'))

import numpy as np,json,os
for f in os.listdir('x'):
    i=f[:-4]
    if os.path.exists(f'b/{i}.json'):continue
    try:d=np.load('x/'+f);d['qpe']
    except Exception:continue
    np.stack([d[f'ir{k}'] for k in range(4)]).tofile(f'b/{i}.ir');d['fl'].astype('<f8').tofile(f'b/{i}.fl');json.dump([float(x) for x in d['ts']],open(f'b/{i}.json','w'))

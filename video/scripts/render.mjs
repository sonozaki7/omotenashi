import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const installed=`${homedir()}/.local/share/t3-demo-tools/venv/bin/python`;
const python=process.env.OMOTENASHI_FILM_PYTHON||(existsSync(installed)?installed:'python3');
for(const args of [['video/cinematic/render_demo.py','video/cinematic/project.json','--output','docs/media/omotenashi-demo.mp4','--overwrite'],['video/cinematic/export_assets.py']]){
 const p=spawnSync(python,args,{cwd:root,stdio:'inherit'});if(p.status!==0)process.exit(p.status||1);
}

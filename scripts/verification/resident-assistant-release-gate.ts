import assert from 'node:assert/strict'
import { basename, delimiter, join, resolve } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { verificationWorkflow, verifyVerificationDirectory, type VerificationManifest } from './verification-artifacts'

const scenes = ['commission-mixed','commission-research','commission-training','commission-handover','commission-exhibition',
  'commission-holdout','commission-plain','commission-mixed','commission-research']
const read = <T>(path: string): T => JSON.parse(readFileSync(path,'utf8'))
type FileHash = {file:string;sha256:string}

// The optional pair of logs audits existing runs without using a model connection.
await verificationWorkflow('resident-assistant-release-gate', async run => {
  const logs = process.env.PHANERIS_VERIFICATION_GATE_LOGS?.split(delimiter)
  if (logs) assert.equal(logs.length,2,'Supply two full, independently recorded rounds.')
  const env = {...process.env,PHANERIS_VERIFICATION_APP:'source',PHANERIS_VERIFICATION_SCENES:scenes.join(',')}
  const runs: {round:number; index:number; scene:string; evidence:string; passed:boolean; build:string[]; model:string}[] = []
  let verificationFiles: FileHash[] | undefined
  const directories = new Set<string>()
  const firstInputs = new Set<string>()
  const firstAnswerRuns = new Set<string>()
  const infrastructure: string[] = []
  const missing: {round:number; index:number; scene:string}[] = []
  for (const round of [1,2]) {
    let log: string
    if (logs) log=readFileSync(logs[round-1]!,'utf8')
    else {
      const child=Bun.spawn([process.execPath,'run','scripts/verification/assistant-product-native-workflow.ts'],{
        env,stdout:'pipe',stderr:'inherit',
      })
      log=await new Response(child.stdout).text()
      if (await child.exited !== 0) infrastructure.push('Round '+round+' exited unsuccessfully')
      writeFileSync(join(run.directory,'round-'+round+'.log'),log)
    }
    const records=log.split(/\r?\n/).filter(line => line.startsWith('{"passed":')).map(line => JSON.parse(line) as {output:string})
    if (records.length !== scenes.length) infrastructure.push('Round '+round+' recorded '+records.length+' of '+scenes.length+' scenarios')
    let next = 0
    for (const {output} of records) {
      const directory=resolve(output)
      assert(!directories.has(directory),'A run directory was counted twice')
      directories.add(directory)
      const manifest=read<VerificationManifest>(join(directory,'manifest.json'))
      const build=read<{mode:string;model:string;files:FileHash[];verificationFiles?:FileHash[]}>(join(directory,'build.json'))
      const result=read<{id:string;passed:boolean}[]>(join(directory,'scenes.json'))
      assert.equal(result.length,1,'Each isolated workspace must run exactly one scene')
      assert.equal(build.mode,'default','The release trial must use the unconfigured entry')
      const expected=result[0]!.id
      const index=scenes.indexOf(expected,next)
      if (index < 0) { infrastructure.push('Unexpected or out-of-order scene in round '+round+': '+expected); continue }
      for (;next<index;next++) missing.push({round,index:next+1,scene:scenes[next]!})
      next=index+1
      assert.deepEqual(build.files.map(file => basename(file.file)), ['main.cjs', 'bundle.js'])
      if (!runs.length) verificationFiles=build.verificationFiles
      assert.deepEqual(build.verificationFiles,verificationFiles,'A verification driver changed between scenes')
      if (verificationFiles) assert(verificationFiles.length===4 && verificationFiles.every(file => /^[a-f0-9]{64}$/.test(file.sha256)))
      if (manifest.exitCode === 0) {
        verifyVerificationDirectory(directory, { workflow:'assistant-product-native', minimum:1, required:['scenes.json','build.json','transcript.json'] })
        const first = read<{inputId:string;answerOperationId?:string}[]>(join(directory,'transcript.json'))[0]
        assert(first?.inputId && first.answerOperationId, 'The first foreground input has no recorded Runtime answer')
        assert(!firstInputs.has(first.inputId), 'The same foreground submission was counted in two workspaces')
        assert(!firstAnswerRuns.has(first.answerOperationId), 'A foreground Runtime response was counted in two workspaces')
        firstInputs.add(first.inputId)
        firstAnswerRuns.add(first.answerOperationId)
      }
      const hashes=build.files.map(file => file.sha256)
      assert(hashes.length===2 && hashes.every(hash => /^[a-f0-9]{64}$/.test(hash)),'Missing Host or provider-process build identifier')
      assert(!runs.length || build.model===runs[0]!.model && JSON.stringify(hashes)===JSON.stringify(runs[0]!.build),'The build or model changed between runs')
      runs.push({round,index:index+1,scene:expected,evidence:basename(directory),model:build.model,build:hashes,
        passed:manifest.exitCode===0 && manifest.passed===1 && manifest.sceneIds[0]===expected && result[0]!.passed})
    }
    for (;next<scenes.length;next++) missing.push({round,index:next+1,scene:scenes[next]!})
  }
  run.json('rounds.json',{expectedPerRound:scenes.length,runs,missing,infrastructure,verificationFiles})
  assert.deepEqual(infrastructure,[])
  assert.deepEqual(missing,[])
  assert.equal(runs.filter(row => row.passed).length,2*scenes.length,'Both complete rounds must pass')
  run.complete(['first-nine-live-desktop-scenes','second-nine-same-build-and-model'],['Signed installer and production messaging destinations'])
})

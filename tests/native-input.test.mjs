import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';
test('native input preserves press/release edges, coalesces motion and fails visibly at capacity',async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'native-input-'));
 try{const file=path.join(temp,'NativeInputHarness.java');await fs.writeFile(file,`package com.tars.agentremote;
import java.util.*;import java.util.concurrent.*;import java.util.concurrent.atomic.*;
public class NativeInputHarness {
 public static void main(String[] args)throws Exception {
  List<String> events=Collections.synchronizedList(new ArrayList<>());CountDownLatch blocked=new CountDownLatch(1),release=new CountDownLatch(1),done=new CountDownLatch(1);
  NativeInputQueue queue=new NativeInputQueue(message->{throw new AssertionError(message);});
  queue.enqueue(()->{blocked.countDown();try{release.await();}catch(InterruptedException error){Thread.currentThread().interrupt();}},false);blocked.await();
  queue.enqueue(()->events.add("down"),false);for(int i=0;i<1000;i++){int n=i;queue.enqueue(()->events.add("move"+n),true);}queue.enqueue(()->{events.add("up");done.countDown();},false);release.countDown();if(!done.await(5,TimeUnit.SECONDS))throw new AssertionError("Stalled input");queue.close();
  if(!events.equals(Arrays.asList("down","move999","up")))throw new AssertionError(events);
  AtomicInteger failures=new AtomicInteger();CountDownLatch busy=new CountDownLatch(1),unblock=new CountDownLatch(1);NativeInputQueue full=new NativeInputQueue(message->failures.incrementAndGet());full.enqueue(()->{busy.countDown();try{unblock.await();}catch(InterruptedException error){Thread.currentThread().interrupt();}},false);busy.await();for(int i=0;i<100;i++)full.enqueue(()->{},false);unblock.countDown();full.close();if(failures.get()!=1)throw new AssertionError("Overflow not reported exactly once");System.out.println("NATIVE_INPUT_OK");
 }
}`);
 execFileSync('javac',['-encoding','UTF-8','-d',temp,'android/app/src/main/java/com/tars/agentremote/NativeInputQueue.java',file],{timeout:30000});assert.match(execFileSync('java',['-cp',temp,'com.tars.agentremote.NativeInputHarness'],{encoding:'utf8',timeout:10000}),/NATIVE_INPUT_OK/);
 }finally{await fs.rm(temp,{recursive:true,force:true});}
});

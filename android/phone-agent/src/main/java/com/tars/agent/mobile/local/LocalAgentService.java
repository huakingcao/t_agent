package com.tars.agent.mobile.local;
import android.app.*;import android.content.*;import android.os.*;
/** Foreground owner for phone-local work; no workstation connection is involved. */
public final class LocalAgentService extends Service {
 public void onCreate(){super.onCreate();NotificationManager manager=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);manager.createNotificationChannel(new NotificationChannel("local-agent","手机本地Agent任务",NotificationManager.IMPORTANCE_LOW));}
 public int onStartCommand(Intent intent,int flags,int startId){startForeground(310,new Notification.Builder(this,"local-agent").setSmallIcon(android.R.drawable.stat_notify_sync).setContentTitle("手机本地Agent执行中").setContentText("模型连接与工具在手机运行；可在App停止任务").setOngoing(true).build());if(intent!=null&&intent.getStringExtra("id")!=null){LocalAgentEngine engine=LocalAgentEngine.get(this);engine.execute(intent.getStringExtra("id"));new Handler(Looper.getMainLooper()).postDelayed(new Runnable(){public void run(){if(engine.runs.isEmpty())stopSelf();else new Handler(Looper.getMainLooper()).postDelayed(this,1000);}},1000);}else stopSelf();return START_NOT_STICKY;}
 public void onTimeout(int startId,int type){LocalAgentEngine engine=LocalAgentEngine.get(this);for(String id:engine.runs.keySet())engine.stop(id);stopSelf();}
 public void onDestroy(){LocalAgentEngine engine=LocalAgentEngine.get(this);for(String id:engine.runs.keySet())engine.stop(id);super.onDestroy();}
 public IBinder onBind(Intent intent){return null;}
}

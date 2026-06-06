import { assertEquals, assertInstanceOf } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { SharedMemoryManager, SharedMemoryBuffer } from "../../core/common/shared_memory.ts";
import { SharedMemoryHandle } from "../../core/common/types.ts";

Deno.test("SharedMemoryManager - 创建和读取共享内存区域", () => {
  const manager = new SharedMemoryManager();
  
  const data = new TextEncoder().encode("hello world");
  const handle = manager.createRegion(data, "test-tx");
  
  assertEquals(handle.transactionId, "test-tx");
  assertEquals(handle.size, data.length);
  assertEquals(handle.byteOffset, 0);
  
  const readData = manager.readRegion(handle);
  assertEquals(new TextDecoder().decode(readData), "hello world");
});

Deno.test("SharedMemoryManager - 引用计数和自动清理", () => {
  const manager = new SharedMemoryManager();
  
  const data = new TextEncoder().encode("test data");
  const handle = manager.createRegion(data, "tx1");
  
  assertEquals(manager.getRefCount(handle.regionId), 1);
  
  manager.incrementRef(handle.regionId);
  assertEquals(manager.getRefCount(handle.regionId), 2);
  
  manager.decrementRef(handle.regionId);
  assertEquals(manager.getRefCount(handle.regionId), 1);
  
  manager.decrementRef(handle.regionId);
  assertEquals(manager.getRefCount(handle.regionId), 0);
  
  manager.clear();
});

Deno.test("SharedMemoryManager - 按事务隔离", () => {
  const manager = new SharedMemoryManager();
  
  const handle1 = manager.createRegion(new TextEncoder().encode("data1"), "tx1");
  const handle2 = manager.createRegion(new TextEncoder().encode("data2"), "tx2");
  
  const tx1Regions = manager.getTransactionRegions("tx1");
  assertEquals(tx1Regions.length, 1);
  assertEquals(tx1Regions[0], handle1.regionId);
  
  const tx2Regions = manager.getTransactionRegions("tx2");
  assertEquals(tx2Regions.length, 1);
  assertEquals(tx2Regions[0], handle2.regionId);
  
  manager.clearTransaction("tx1");
  assertEquals(manager.getTransactionRegions("tx1").length, 0);
  assertEquals(manager.getTransactionRegions("tx2").length, 1);
});

Deno.test("SharedMemoryBuffer - 便捷写入和读取", () => {
  const buffer = new SharedMemoryBuffer(1024);
  
  buffer.writeString("hello");
  buffer.writeUInt32(42);
  buffer.writeFloat64(3.14);
  
  buffer.seek(0);
  assertEquals(buffer.readString(5), "hello");
  assertEquals(buffer.readUInt32(), 42);
  assertEquals(Math.abs(buffer.readFloat64() - 3.14) < 0.001, true);
});

Deno.test("SharedMemoryBuffer - 从句柄创建", () => {
  const manager = new SharedMemoryManager();
  const data = new TextEncoder().encode("test from handle");
  const handle = manager.createRegion(data, "tx1");
  
  const buffer = SharedMemoryBuffer.fromHandle(handle);
  assertEquals(buffer.readString(16), "test from handle");
});

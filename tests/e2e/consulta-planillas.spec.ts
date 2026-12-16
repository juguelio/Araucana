import { expect,test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import * as X from "xlsx";
const url=process.env.E2E_DATABASE_URL;
if(!url || process.env.E2E_ISOLATED_DATABASE!=="1" || !["localhost","127.0.0.1"].includes(new URL(url).hostname))throw Error("Se requiere base aislada local.");
const db=new PrismaClient({datasourceUrl:url}), id=randomUUID(), email=id+"@example.test", month="2042-04",key="salary-reference:v1:"+month;
function book(rows:unknown[][],xls=false) {const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),"Datos");return {name:xls?"archivo.xls":"referencia.xlsx",mimeType:"application/octet-stream",buffer:X.write(wb,{type:"buffer",bookType:xls?"biff8":"xlsx",compression:true}) as Buffer};}
test.afterAll(async()=>{await db.appSetting.deleteMany({where:{key,updatedBy:id}});await db.auditLog.deleteMany({where:{actorId:id}});await db.user.deleteMany({where:{id}});await db.$disconnect();});
test("administración simula y confirma referencias sin registrar pagos",async({page})=>{
  expect(await db.appSetting.count({where:{key}})).toBe(0);
  const counts=()=>Promise.all([db.accountingEntry.count(),db.payrollSettlement.count(),db.payrollBankBatch.count()]);const before=await counts();
  await db.user.create({data:{id,email,role:"ADMIN",isActive:true,passwordHash:await bcrypt.hash(id,4)}});
  expect((await page.request.post("/api/v1/auth/login",{data:{email,password:id}})).status()).toBe(200);
  await page.goto("/admin/contabilidad/referencias?month="+month);
  await page.getByText("Importar tres planillas de referencia",{exact:true}).click();
  await page.locator('[name=novedades]').setInputFiles(book([[Math.round((Date.UTC(2042,3,1)-Date.UTC(1899,11,30))/86400000)],[],["Personal"],["Persona sintética","8 horas"]]));
  await page.locator('[name=distribucion]').setInputFiles(book([["Sueldos abril 2042"],[],["Nombre","Sueldo","Descuento","A depositar"],["BPN"],["Persona sintética",12,null,12]]));
  await page.locator('[name=bpn]').setInputFiles(book([["CBU destino","CUIT destino","Nombre destino","Importe","Moneda","Referencia","Fecha"],["dato sintético","dato sintético","Persona sintética",11,"ARS","abril2042",52000]],true));
  await page.getByRole("button",{name:"Simular importación"}).click();await expect(page.getByRole("heading",{name:"Simulación · "+month})).toBeVisible();
  expect(await db.appSetting.count({where:{key}})).toBe(0);
  await page.getByRole("checkbox",{name:/Confirmo importar/}).check();await page.getByRole("button",{name:"Confirmar importación"}).click();
  await expect(page.getByRole("status").filter({hasText:"Período importado y verificado"})).toBeVisible();
  await page.getByRole("button",{name:"Simular importación"}).click();await expect(page.getByText(/Sin cambios: las tres fuentes/)).toBeVisible();
  await page.getByRole("link",{name:"Abrir mes importado"}).click();await expect(page.getByRole("rowheader",{name:"Persona sintética"})).toBeVisible();
  expect(await db.appSetting.count({where:{key,updatedBy:id}})).toBe(1);expect(await counts()).toEqual(before);
});

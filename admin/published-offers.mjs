export async function persistPublishedOffer(client, { curatedId, publicId, curatedPayload, publicPayload }) {
  if (!curatedId) throw new Error("Identificador da oferta curada ausente.");
  const curatedResult = await client.from("ofertas_curadas").update(curatedPayload).eq("id", curatedId);
  if (curatedResult.error) throw curatedResult.error;
  if (publicId && publicPayload) {
    const publicResult = await client.from("ofertas").update(publicPayload).eq("id", publicId);
    if (publicResult.error) throw publicResult.error;
  }
}

export async function removePublishedOffer(client, { curatedId, publicId }) {
  if (!curatedId) throw new Error("Identificador da oferta curada ausente.");
  if (publicId) {
    const publicResult = await client.from("ofertas").delete().eq("id", publicId);
    if (publicResult.error) throw publicResult.error;
  }
  const curatedResult = await client.from("ofertas_curadas").delete().eq("id", curatedId);
  if (curatedResult.error) throw curatedResult.error;
}

const MARCAS = ["Xiaomi","Samsung","Motorola","Apple","LG","Electrolux","Brastemp","Consul","Tramontina","Nintendo","Acer","Lenovo","Malwee","Elgin","Stanley","KaBuM!","Philips","JBL","Sony","Asus","Dell","HP","Positivo","TCL","Hisense","Midea","Britânia","Mondial","Oster","WAP","Logitech","Kingston","Intelbras","Canon","Epson","Panasonic","Arno","Philco"];
const normalizar = value => String(value || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function inferirMarca(...valores) {
  const texto = " " + normalizar(valores.join(" ")) + " ";
  for (const marca of MARCAS) {
    const termo = normalizar(marca);
    if (termo && texto.includes(" " + termo + " ")) return marca;
  }
  return "";
}

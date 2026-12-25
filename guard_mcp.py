from typing import Literal
from mcp.server.fastmcp import FastMCP
from workflow import check_records, replay

server = FastMCP("AgentGuard")
server.tool()(check_records)


@server.tool()
def simulate(scenario: Literal["clean", "swap", "omit", "persistent"], batch: int = 6) -> dict[str, object]:
    """Compare two synthetic migrations without modifying external records."""
    if not 1 <= batch <= 10:
        raise ValueError("Batch must be between 1 and 10")
    return replay.invoke({"config": dict(scenario=scenario, fault_batch=batch)})["delta"]


if __name__ == "__main__":
    server.run(transport="stdio")


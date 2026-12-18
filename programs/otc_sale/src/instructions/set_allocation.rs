use anchor_lang::prelude::*;

use crate::{
    error::OtcSaleError,
    events::{AllocationSetEvent, CommonFields},
    state::{
        base_bought, quote_owed, Allocation, OtcSale, SaleState, ALLOCATION_VERSION,
        OTC_SALE_VERSION, SEED_ALLOCATION, SEED_OTC_SALE,
    },
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SetAllocationArgs {
    pub base_amount: u64,
}

#[event_cpi]
#[derive(Accounts)]
pub struct SetAllocation<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    pub authority: Signer<'info>,

    #[account(
        mut,
        constraint = otc_sale.version == OTC_SALE_VERSION @ OtcSaleError::InvalidSaleVersion,
        has_one = authority @ OtcSaleError::InvalidAuthority,
        seeds = [
            SEED_OTC_SALE,
            otc_sale.seller.as_ref(),
            otc_sale.base_mint.as_ref(),
            otc_sale.quote_mint.as_ref(),
            otc_sale.nonce.to_le_bytes().as_ref(),
        ],
        bump = otc_sale.pda_bump,
    )]
    pub otc_sale: Box<Account<'info, OtcSale>>,

    /// CHECK: The wallet the allocation is for. It can be any address and does not sign.
    pub recipient: UncheckedAccount<'info>,

    #[account(
        init_if_needed,
        payer = payer,
        space = 8 + Allocation::INIT_SPACE,
        seeds = [SEED_ALLOCATION, otc_sale.key().as_ref(), recipient.key().as_ref()],
        bump,
        constraint = allocation.is_new() || allocation.version == ALLOCATION_VERSION @ OtcSaleError::InvalidAllocationVersion,
    )]
    pub allocation: Box<Account<'info, Allocation>>,

    pub system_program: Program<'info, System>,
}

impl SetAllocation<'_> {
    pub fn validate(&self, args: &SetAllocationArgs) -> Result<()> {
        let otc_sale = &self.otc_sale;
        // An allocation created by this call is all zeroes here, so its size and its payments read as zero.
        let allocation = &self.allocation;
        let now = Clock::get()?.unix_timestamp;

        require!(otc_sale.state == SaleState::Open, OtcSaleError::SaleNotOpen);
        require_gt!(
            otc_sale.funding_deadline(),
            now,
            OtcSaleError::FundingDeadlineReached
        );

        // The cost of the whole escrow fits in a u64, so a size whose cost does not fit is above the escrow.
        let new_quote_owed = quote_owed(args.base_amount, otc_sale.price)
            .ok_or(OtcSaleError::TotalBaseAllocatedAboveMax)?;
        require_gte!(
            new_quote_owed,
            allocation.quote_funded,
            OtcSaleError::AllocationBelowFunded
        );

        // The most this allocation can hold is the escrow less what the other allocations hold.
        let base_allocated_elsewhere = otc_sale.total_base_allocated - allocation.base_amount;
        require_gte!(
            otc_sale.max_base_amount - base_allocated_elsewhere,
            args.base_amount,
            OtcSaleError::TotalBaseAllocatedAboveMax
        );

        Ok(())
    }

    pub fn handle(ctx: Context<Self>, args: SetAllocationArgs) -> Result<()> {
        let clock = Clock::get()?;
        let otc_sale = &mut ctx.accounts.otc_sale;
        let allocation = &mut ctx.accounts.allocation;

        if allocation.is_new() {
            allocation.set_inner(Allocation {
                version: ALLOCATION_VERSION,
                otc_sale: otc_sale.key(),
                recipient: ctx.accounts.recipient.key(),
                base_amount: 0,
                quote_funded: 0,
                is_settled: false,
                pda_bump: ctx.bumps.allocation,
            });
            otc_sale.num_allocations += 1;
        }

        // The tokens bought are capped at the allocation's size, so a new size can change them.
        let base_bought_before = base_bought(
            allocation.base_amount,
            allocation.quote_funded,
            otc_sale.price,
        );
        let base_bought_after =
            base_bought(args.base_amount, allocation.quote_funded, otc_sale.price);

        otc_sale.total_base_allocated =
            otc_sale.total_base_allocated - allocation.base_amount + args.base_amount;
        otc_sale.total_base_sold =
            otc_sale.total_base_sold - base_bought_before + base_bought_after;

        allocation.base_amount = args.base_amount;

        if args.base_amount == 0 {
            allocation.close(ctx.accounts.payer.to_account_info())?;
            otc_sale.num_allocations -= 1;
        }

        otc_sale.seq_num += 1;

        emit_cpi!(AllocationSetEvent {
            common: CommonFields::new(&clock, otc_sale.seq_num),
            otc_sale: otc_sale.key(),
            allocation: allocation.key(),
            recipient: ctx.accounts.recipient.key(),
            base_amount: args.base_amount,
            total_base_allocated: otc_sale.total_base_allocated,
            total_base_sold: otc_sale.total_base_sold,
            num_allocations: otc_sale.num_allocations,
            pda_bump: ctx.bumps.allocation,
        });

        Ok(())
    }
}
